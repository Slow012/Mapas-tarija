import os
import logging
import time
from twilio.rest import Client
from dotenv import load_dotenv
load_dotenv()

from src.tenant import Tenant, get_tenant
from src.turnos import (
    get_servicios, formatear_servicios,
    get_proximos_dias_disponibles,
    crear_turno, cancelar_turno,
    get_turnos_cliente, formatear_turno,
)
from src.interprete import interpretar_eleccion, interpretar_dia_libre
from src.calendario import crear_evento, cancelar_evento
from src.recordatorios import notificar_dueno_turno_nuevo, notificar_dueno_cancelacion


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s — %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger("bot_turnos")


# --- Credenciales Twilio ---

TWILIO_SID        = os.environ.get("TWILIO_SID", "")
TWILIO_TOKEN      = os.environ.get("TWILIO_TOKEN", "")
TWILIO_NUMERO     = os.environ.get("TWILIO_NUMERO", "")  # ej: +14155238886
ID_TENANT         = os.environ.get("TENANT_ID", "default")

if not TWILIO_SID or not TWILIO_TOKEN or not TWILIO_NUMERO:
    log.warning("Faltan credenciales de Twilio. El bot no puede enviar mensajes.")


# --- Sesiones en memoria (TTL: 30 min) ---

SESION_TTL = 30 * 60
_sesiones: dict[str, dict] = {}


def _sesion_nueva() -> dict:
    """Estado inicial de un usuario."""
    return {
        "nombre":          "",
        "estado":          "inicio",
        "servicio_tmp":    None,
        "servicios":       [],
        "dias_tmp":        [],
        "horarios_tmp":    [],
        "dia_elegido":     None,
        "turno_cancelar":  None,
        "ultimo_contacto": time.time(),
    }


def _limpiar_sesiones_vencidas() -> None:
    """Borra sesiones sin actividad reciente."""
    ahora    = time.time()
    vencidas = [uid for uid, s in _sesiones.items() if ahora - s.get("ultimo_contacto", 0) > SESION_TTL]
    for uid in vencidas:
        del _sesiones[uid]


def get_sesion(usuario_id: str) -> dict:
    """Devuelve la sesión del usuario, creándola si no existe."""
    _limpiar_sesiones_vencidas()
    if usuario_id not in _sesiones:
        _sesiones[usuario_id] = _sesion_nueva()
        log.info("Sesión nueva: %s", usuario_id)
    sesion = _sesiones[usuario_id]
    sesion["ultimo_contacto"] = time.time()
    return sesion


def _reset_sesion(sesion: dict) -> None:
    """Reinicia el flujo conservando el nombre."""
    nombre = sesion.get("nombre", "")
    sesion.clear()
    sesion.update(_sesion_nueva())
    sesion["nombre"] = nombre


# --- Envío de mensajes via Twilio ---

def enviar_texto(usuario_id: str, texto: str) -> bool:
    """Envía un mensaje de texto por WhatsApp via Twilio."""
    if not TWILIO_SID or not TWILIO_TOKEN or not TWILIO_NUMERO:
        log.error("Credenciales de Twilio no configuradas.")
        return False

    try:
        client = Client(TWILIO_SID, TWILIO_TOKEN)
        client.messages.create(
            from_=f"whatsapp:{TWILIO_NUMERO}",
            to=f"whatsapp:+{usuario_id}",
            body=texto,
        )
        return True
    except Exception as e:
        log.error("Error enviando mensaje a %s: %s", usuario_id, e)
        return False


# --- Motor de conversación ---

def process_message_turnos(usuario_id: str, mensaje: str, tenant: Tenant) -> None:
    """Punto de entrada del bot. Normaliza el número y despacha al handler correcto."""
    # Twilio manda el número sin whatsapp: pero por las dudas lo limpiamos
    usuario_id = usuario_id.replace("whatsapp:", "").replace("+", "").strip()

    sesion    = get_sesion(usuario_id)
    msg_lower = mensaje.lower().strip()

    log.info("Mensaje de %s | estado=%s | %r", usuario_id, sesion["estado"], mensaje)

    handlers = {
        "esperando_confirmacion_recordatorio": _handle_recordatorio,
        "confirmando_cancelacion":             _handle_cancelacion,
        "eligiendo_hora":                      _handle_hora,
        "eligiendo_dia":                       _handle_dia,
        "eligiendo_servicio":                  _handle_servicio,
        "pidiendo_nombre":                     _handle_nombre,
    }

    if sesion["estado"] in handlers:
        handlers[sesion["estado"]](usuario_id, msg_lower, mensaje, sesion, tenant)
        return

    if not sesion["nombre"]:
        enviar_texto(usuario_id, f"Hola! Soy el asistente de *{tenant.nombre}* 📅\n\n¿Cuál es tu nombre?")
        sesion["estado"] = "pidiendo_nombre"
        return

    _handle_inicio(usuario_id, msg_lower, sesion, tenant)


def _handle_inicio(usuario_id: str, msg_lower: str, sesion: dict, tenant: Tenant) -> None:
    """Detecta la intención del usuario en estado libre."""
    if any(p in msg_lower for p in ["turno", "sacar", "reservar", "quiero", "necesito", "agendar", "hora"]):
        _iniciar_reserva(usuario_id, sesion, tenant)

    elif any(p in msg_lower for p in ["mis turnos", "ver turno", "tengo turno", "cuando tengo"]):
        _mostrar_turnos(usuario_id, sesion, tenant)

    elif any(p in msg_lower for p in ["cancelar", "cancel"]):
        _iniciar_cancelacion(usuario_id, sesion, tenant)

    elif any(p in msg_lower for p in ["reprogramar", "cambiar", "mover"]):
        _iniciar_reprogramacion(usuario_id, sesion, tenant)

    else:
        enviar_texto(usuario_id, f"Hola {sesion['nombre']}! 😊\n\n¿Qué querés hacer?\n\n{_menu()}")


# --- Handlers por estado ---

def _handle_nombre(usuario_id, msg_lower, mensaje, sesion, tenant):
    """Guarda el nombre y muestra el menú principal."""
    nombre = mensaje.strip()
    if len(nombre) < 2:
        enviar_texto(usuario_id, "Por favor ingresá tu nombre completo.")
        return
    sesion["nombre"] = nombre.title()
    sesion["estado"] = "inicio"
    enviar_texto(usuario_id, f"Hola *{sesion['nombre']}*! 👋\n\nBienvenido a *{tenant.nombre}*.\n\n{_menu()}")


def _handle_recordatorio(usuario_id, msg_lower, mensaje, sesion, tenant):
    """Procesa la respuesta al recordatorio de turno."""
    if any(p in msg_lower for p in ["confirmo", "si", "sí", "ok", "dale", "voy"]):
        enviar_texto(usuario_id, "✅ Perfecto! Te esperamos 😊")
        sesion["estado"] = "inicio"
    elif any(p in msg_lower for p in ["cancelar", "no puedo", "no voy", "no"]):
        _cancelar_desde_recordatorio(usuario_id, sesion, tenant)
    else:
        enviar_texto(usuario_id, "Respondé *confirmo* si vas o *cancelar* si no podés.")


def _handle_cancelacion(usuario_id, msg_lower, mensaje, sesion, tenant):
    """Confirma o descarta la cancelación de un turno."""
    if any(p in msg_lower for p in ["si", "sí", "confirmo", "cancelar"]):
        turno = sesion.get("turno_cancelar")
        if turno:
            try:
                cancelar_turno(tenant, turno["id"])
                if turno.get("calendario_id"):
                    cancelar_evento(tenant, turno["calendario_id"])
                notificar_dueno_cancelacion(tenant, turno)
                enviar_texto(usuario_id, "✅ Turno cancelado.\n\nEscribí *turno* cuando quieras sacar otro 📅")
            except Exception as e:
                log.error("Error cancelando turno %s: %s", turno.get("id"), e)
                enviar_texto(usuario_id, "Hubo un problema al cancelar. Intentá de nuevo.")
        _reset_sesion(sesion)

    elif any(p in msg_lower for p in ["no", "volver"]):
        enviar_texto(usuario_id, "Cancelación anulada. Tu turno sigue activo 👍")
        sesion["estado"] = "inicio"

    else:
        enviar_texto(usuario_id, "Respondé *sí* para cancelar o *no* para mantener el turno.")


def _handle_hora(usuario_id, msg_lower, mensaje, sesion, tenant):
    """Procesa la elección de horario."""
    horarios = sesion.get("horarios_tmp", [])
    if not horarios:
        log.warning("Sin horarios en sesión para %s", usuario_id)
        _reset_sesion(sesion)
        enviar_texto(usuario_id, "Algo salió mal. Escribí *turno* para empezar de nuevo.")
        return

    idx = interpretar_eleccion(mensaje, horarios)
    if idx is None:
        opciones = "\n".join(f"{i+1}. {h} hs" for i, h in enumerate(horarios))
        enviar_texto(usuario_id, f"No entendí ese horario 😅\n\nElegí uno de estos:\n{opciones}\n\nPodés escribir el número o la hora, ej: *10:00* o *las 10*")
        return

    _confirmar_turno(usuario_id, sesion, tenant, idx)


def _handle_dia(usuario_id, msg_lower, mensaje, sesion, tenant):
    """Procesa la elección de día."""
    dias = sesion.get("dias_tmp", [])
    if not dias:
        log.warning("Sin días en sesión para %s", usuario_id)
        _reset_sesion(sesion)
        enviar_texto(usuario_id, "Algo salió mal. Escribí *turno* para empezar de nuevo.")
        return

    idx = interpretar_eleccion(mensaje, [d["display"] for d in dias])

    if idx is None:
        fecha_libre = interpretar_dia_libre(mensaje)
        if fecha_libre:
            idx = next((i for i, d in enumerate(dias) if d["fecha"] == fecha_libre), None)

    if idx is None:
        opciones = "\n".join(f"{i+1}. {d['display']}" for i, d in enumerate(dias))
        enviar_texto(usuario_id, f"No encontré ese día 😅\n\nLos días disponibles son:\n{opciones}\n\nPodés escribir el número, el día (*jueves*) o *mañana*.")
        return

    _mostrar_horarios(usuario_id, sesion, tenant, idx)


def _handle_servicio(usuario_id, msg_lower, mensaje, sesion, tenant):
    """Procesa la elección de servicio."""
    servicios = sesion.get("servicios") or get_servicios(tenant)
    if not servicios:
        enviar_texto(usuario_id, "No hay servicios configurados aún. Contactá al negocio.")
        sesion["estado"] = "inicio"
        return

    idx = interpretar_eleccion(mensaje, [s["nombre"] for s in servicios])
    if idx is None:
        opciones = "\n".join(f"{i+1}. {s['nombre']}" for i, s in enumerate(servicios))
        enviar_texto(usuario_id, f"No entendí qué servicio querés 😅\n\nElegí uno:\n{opciones}\n\nPodés escribir el número o el nombre, ej: *corte* o *1*")
        return

    _mostrar_dias(usuario_id, sesion, tenant, idx)


# --- Flujos de reserva ---

def _iniciar_reserva(usuario_id, sesion, tenant):
    """Arranca el flujo mostrando los servicios disponibles."""
    try:
        servicios = get_servicios(tenant)
    except Exception as e:
        log.error("Error obteniendo servicios: %s", e)
        enviar_texto(usuario_id, "No pude obtener los servicios. Intentá de nuevo.")
        return

    if not servicios:
        enviar_texto(usuario_id, "No hay servicios configurados aún. Contactá al negocio.")
        return

    sesion["servicios"] = servicios
    sesion["estado"]    = "eligiendo_servicio"
    enviar_texto(usuario_id, f"*¿Qué servicio necesitás?*\n\n{formatear_servicios(servicios)}\n\nEscribí el número o el nombre del servicio.")


def _mostrar_dias(usuario_id, sesion, tenant, idx):
    """Muestra los próximos días con disponibilidad para el servicio elegido."""
    servicios = sesion.get("servicios") or get_servicios(tenant)
    servicio  = servicios[idx]
    sesion["servicio_tmp"] = servicio

    try:
        dias = get_proximos_dias_disponibles(tenant, servicio["duracion"])
    except Exception as e:
        log.error("Error obteniendo días: %s", e)
        enviar_texto(usuario_id, "No pude obtener días disponibles. Intentá de nuevo.")
        return

    if not dias:
        enviar_texto(usuario_id, "No hay turnos disponibles los próximos días 😔\nContactá al negocio para más opciones.")
        sesion["estado"] = "inicio"
        return

    sesion["dias_tmp"] = dias
    sesion["estado"]   = "eligiendo_dia"

    precio     = f" — {servicio['precio']}" if servicio.get("precio") else ""
    texto_dias = "\n".join(f"{i+1}. {d['display']}" for i, d in enumerate(dias))
    enviar_texto(usuario_id, f"*{servicio['nombre']}* — {servicio['duracion']} min{precio}\n\n📅 *¿Qué día preferís?*\n\n{texto_dias}\n\nPodés escribir el número, el día (*jueves*) o *mañana*.")


def _mostrar_horarios(usuario_id, sesion, tenant, idx):
    """Muestra los horarios disponibles para el día elegido."""
    dia = sesion["dias_tmp"][idx]
    sesion["dia_elegido"] = dia

    horarios = dia.get("horarios", [])
    if not horarios:
        enviar_texto(usuario_id, f"No hay horarios disponibles para *{dia['display']}* 😔\nProbá con otro día.")
        return

    sesion["horarios_tmp"] = horarios
    sesion["estado"]       = "eligiendo_hora"

    visibles = horarios[:8]
    texto_h  = "\n".join(f"{i+1}. {h} hs" for i, h in enumerate(visibles))
    extra    = f"\n\n_(y {len(horarios) - 8} horarios más)_" if len(horarios) > 8 else ""
    enviar_texto(usuario_id, f"📅 *{dia['display']}*\n\n⏰ *¿A qué hora?*\n\n{texto_h}{extra}\n\nEscribí el número o la hora directamente, ej: *10:00* o *las 10*.")


def _confirmar_turno(usuario_id, sesion, tenant, idx):
    """Crea el turno, sincroniza con el calendario y notifica al dueño."""
    hora     = sesion["horarios_tmp"][idx]
    servicio = sesion["servicio_tmp"]
    dia      = sesion["dia_elegido"]

    try:
        turno = crear_turno(
            tenant      = tenant,
            cliente_num = usuario_id,
            cliente_nom = sesion["nombre"],
            servicio    = servicio,
            fecha_str   = dia["fecha"],
            hora_inicio = hora,
        )
    except Exception as e:
        log.error("Error creando turno para %s: %s", usuario_id, e)
        enviar_texto(usuario_id, "No pude crear el turno. Intentá de nuevo.")
        return

    # Calendario — si falla no es bloqueante
    try:
        evento_id = crear_evento(tenant, turno)
        if evento_id:
            from src.turnos import get_turnos, guardar_turnos
            turnos = get_turnos(tenant)
            for t in turnos:
                if t["id"] == turno["id"]:
                    t["calendario_id"] = evento_id
            guardar_turnos(tenant, turnos)
    except Exception as e:
        log.warning("No se pudo crear el evento de calendario: %s", e)

    # Notificación al dueño — tampoco bloqueante
    try:
        notificar_dueno_turno_nuevo(tenant, turno)
    except Exception as e:
        log.warning("No se pudo notificar al dueño: %s", e)

    enviar_texto(
        usuario_id,
        f"✅ *Turno confirmado!*\n\n{formatear_turno(turno)}\n\n📍 {tenant.nombre}\n\nTe recordaremos 1 hora antes 🔔\nPara cancelar escribí *cancelar*."
    )

    _reset_sesion(sesion)


# --- Ver / cancelar / reprogramar ---

def _mostrar_turnos(usuario_id, sesion, tenant):
    """Lista los turnos activos del usuario."""
    try:
        turnos = get_turnos_cliente(tenant, usuario_id)
    except Exception as e:
        log.error("Error obteniendo turnos de %s: %s", usuario_id, e)
        enviar_texto(usuario_id, "No pude obtener tus turnos. Intentá de nuevo.")
        return

    if not turnos:
        enviar_texto(usuario_id, f"No tenés turnos activos en *{tenant.nombre}*.\n\nEscribí *turno* para sacar uno 📅")
        return

    cuerpo = "\n\n─────────────\n\n".join(formatear_turno(t) for t in turnos)
    enviar_texto(usuario_id, f"📋 *Tus turnos en {tenant.nombre}:*\n\n{cuerpo}\n\nPara cancelar escribí *cancelar*.")


def _iniciar_cancelacion(usuario_id, sesion, tenant):
    """Muestra el próximo turno y pide confirmación para cancelarlo."""
    try:
        turnos = get_turnos_cliente(tenant, usuario_id)
    except Exception as e:
        log.error("Error obteniendo turnos para cancelar (%s): %s", usuario_id, e)
        enviar_texto(usuario_id, "No pude obtener tus turnos. Intentá de nuevo.")
        return

    if not turnos:
        enviar_texto(usuario_id, "No tenés turnos activos para cancelar.")
        return

    turno = turnos[0]
    sesion["turno_cancelar"] = turno
    sesion["estado"]         = "confirmando_cancelacion"
    enviar_texto(usuario_id, f"¿Confirmás la cancelación?\n\n{formatear_turno(turno)}\n\nRespondé *sí* para cancelar o *no* para mantenerlo.")


def _iniciar_reprogramacion(usuario_id, sesion, tenant):
    """Cancela el turno actual y abre el flujo de reserva de nuevo."""
    try:
        turnos = get_turnos_cliente(tenant, usuario_id)
    except Exception as e:
        log.error("Error obteniendo turnos para reprogramar (%s): %s", usuario_id, e)
        enviar_texto(usuario_id, "No pude obtener tus turnos. Intentá de nuevo.")
        return

    if not turnos:
        enviar_texto(usuario_id, "No tenés turnos activos para reprogramar.")
        return

    turno = turnos[0]
    try:
        cancelar_turno(tenant, turno["id"])
        if turno.get("calendario_id"):
            cancelar_evento(tenant, turno["calendario_id"])
    except Exception as e:
        log.error("Error cancelando turno para reprogramar (%s): %s", usuario_id, e)
        enviar_texto(usuario_id, "No pude reprogramar el turno. Intentá de nuevo.")
        return

    enviar_texto(usuario_id, "Turno anterior cancelado ✅\n\nElegí tu nuevo horario:")

    sesion["servicio_tmp"] = {
        "id":       turno["servicio_id"],
        "nombre":   turno["servicio"],
        "duracion": turno["duracion"],
    }

    try:
        dias = get_proximos_dias_disponibles(tenant, turno["duracion"])
    except Exception as e:
        log.error("Error obteniendo días para reprogramar: %s", e)
        enviar_texto(usuario_id, "No hay turnos disponibles. Contactá al negocio.")
        return

    if not dias:
        enviar_texto(usuario_id, "No hay turnos disponibles. Contactá al negocio.")
        return

    sesion["dias_tmp"] = dias
    sesion["estado"]   = "eligiendo_dia"

    texto_dias = "\n".join(f"{i+1}. {d['display']}" for i, d in enumerate(dias))
    enviar_texto(usuario_id, f"📅 *¿Qué día preferís?*\n\n{texto_dias}")


def _cancelar_desde_recordatorio(usuario_id, sesion, tenant):
    """Cancela cuando el usuario rechaza el recordatorio."""
    try:
        turnos = get_turnos_cliente(tenant, usuario_id)
        if turnos:
            turno = turnos[0]
            cancelar_turno(tenant, turno["id"])
            if turno.get("calendario_id"):
                cancelar_evento(tenant, turno["calendario_id"])
            notificar_dueno_cancelacion(tenant, turno)
            enviar_texto(usuario_id, "✅ Turno cancelado. Gracias por avisar 🙏\nEscribí *turno* cuando quieras sacar otro.")
        else:
            enviar_texto(usuario_id, "No encontré turnos activos para cancelar.")
    except Exception as e:
        log.error("Error cancelando desde recordatorio (%s): %s", usuario_id, e)
        enviar_texto(usuario_id, "No pude cancelar el turno. Contactá al negocio.")
    finally:
        sesion["estado"] = "inicio"


# --- Utils ---

def _menu() -> str:
    return (
        "📅 *sacar turno* — reservar un nuevo turno\n"
        "📋 *mis turnos* — ver tus turnos activos\n"
        "❌ *cancelar* — cancelar un turno\n"
        "🔄 *reprogramar* — cambiar fecha y hora"
    )


# --- Punto de entrada desde app.py ---

def procesar_mensaje_bot(texto_usuario: str, numero_usuario: str) -> None:
    """Llamado desde app.py. Instancia el tenant y arranca el motor."""
    try:
        tenant = get_tenant(ID_TENANT)
        if not tenant:
            log.error("Tenant '%s' no encontrado.", ID_TENANT)
            return

        process_message_turnos(usuario_id=numero_usuario, mensaje=texto_usuario, tenant=tenant)

    except Exception as e:
        log.error("Error no manejado para %s: %s", numero_usuario, e, exc_info=True)