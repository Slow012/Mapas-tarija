"""
src/recordatorios.py — Sistema de recordatorios automáticos.

Corre en un hilo separado y manda recordatorios 1 hora antes de cada turno.
También maneja la reprogramación cuando el cliente responde al recordatorio.

Uso en app.py:
    from src.recordatorios import iniciar_recordatorios
    iniciar_recordatorios()  # arranca el hilo en background
"""

import json
import threading
import time
from datetime import datetime, timedelta
from src.tenant  import listar_tenants
from src.turnos  import get_turnos, formatear_fecha
from src.whatsapp import enviar_texto


# ─────────────────────────────────────────────
# Recordatorio 1 hora antes
# ─────────────────────────────────────────────

def check_recordatorios() -> None:
    """
    Revisa todos los turnos de todos los negocios y manda
    recordatorio si falta 1 hora para el turno.
    Corre cada 10 minutos.
    """
    while True:
        try:
            ahora     = datetime.now()
            en_1_hora = ahora + timedelta(hours=1)

            for tenant in listar_tenants():
                if tenant.tipo != "turnos":
                    continue

                turnos = get_turnos(tenant)

                for turno in turnos:
                    if turno["estado"] != "confirmado":
                        continue

                    # Reconstruye el datetime del turno
                    turno_dt = datetime.strptime(
                        f"{turno['fecha']} {turno['hora_inicio']}",
                        "%Y-%m-%d %H:%M"
                    )

                    # Manda recordatorio si falta entre 55 y 65 minutos
                    diff_min = (turno_dt - ahora).total_seconds() / 60
                    if 55 <= diff_min <= 65:
                        if not turno.get("recordatorio_enviado"):
                            _enviar_recordatorio(tenant, turno)

        except Exception as e:
            print(f"[ERROR] Recordatorios: {e}")

        # Revisa cada 10 minutos
        time.sleep(600)


def _enviar_recordatorio(tenant, turno: dict) -> None:
    """Manda el recordatorio al cliente y al dueño del negocio."""
    fecha_dt = datetime.strptime(turno["fecha"], "%Y-%m-%d")

    # Mensaje al cliente
    msg_cliente = (
        f"⏰ *Recordatorio de turno*\n\n"
        f"Hola {turno['cliente_nom']}! Te recordamos que en *1 hora* tenés:\n\n"
        f"📅 {formatear_fecha(fecha_dt)}\n"
        f"⏰ {turno['hora_inicio']} hs\n"
        f"✂️ {turno['servicio']} en *{tenant.nombre}*\n\n"
        f"¿Podés asistir?\n"
        f"Respondé *confirmo* o *cancelar*"
    )
    enviar_texto(turno["cliente_num"], msg_cliente)

    # Notificación al dueño
    if tenant.whatsapp_dueno:
        msg_dueno = (
            f"🔔 *Turno en 1 hora*\n\n"
            f"Cliente: {turno['cliente_nom']} ({turno['cliente_num']})\n"
            f"Servicio: {turno['servicio']}\n"
            f"Hora: {turno['hora_inicio']} hs"
        )
        enviar_texto(tenant.whatsapp_dueno, msg_dueno)

    # Marca el recordatorio como enviado
    _marcar_recordatorio(tenant, turno["id"])
    print(f"[OK] Recordatorio enviado → {turno['cliente_num']} ({turno['servicio']})")


def _marcar_recordatorio(tenant, turno_id: str) -> None:
    """Marca el turno para no mandar el recordatorio dos veces."""
    from src.turnos import get_turnos, guardar_turnos
    turnos = get_turnos(tenant)
    for t in turnos:
        if t["id"] == turno_id:
            t["recordatorio_enviado"] = True
            break
    guardar_turnos(tenant, turnos)


# ─────────────────────────────────────────────
# Notificación de turno nuevo al dueño
# ─────────────────────────────────────────────

def notificar_dueno_turno_nuevo(tenant, turno: dict) -> None:
    """
    Notifica al dueño del negocio cuando se reserva un turno nuevo.
    """
    if not hasattr(tenant, 'whatsapp_dueno') or not tenant.whatsapp_dueno:
        return

    fecha_dt = datetime.strptime(turno["fecha"], "%Y-%m-%d")

    msg = (
        f"🆕 *Nuevo turno reservado*\n\n"
        f"📅 {formatear_fecha(fecha_dt)}\n"
        f"⏰ {turno['hora_inicio']} — {turno['hora_fin']} hs\n"
        f"✂️ {turno['servicio']}\n"
        f"👤 {turno['cliente_nom']} ({turno['cliente_num']})\n"
        f"🆔 Código: {turno['id'][-8:]}"
    )
    enviar_texto(tenant.whatsapp_dueno, msg)


def notificar_dueno_cancelacion(tenant, turno: dict) -> None:
    """Notifica al dueño cuando un cliente cancela."""
    if not hasattr(tenant, 'whatsapp_dueno') or not tenant.whatsapp_dueno:
        return

    fecha_dt = datetime.strptime(turno["fecha"], "%Y-%m-%d")

    msg = (
        f"❌ *Turno cancelado*\n\n"
        f"📅 {formatear_fecha(fecha_dt)}\n"
        f"⏰ {turno['hora_inicio']} hs\n"
        f"✂️ {turno['servicio']}\n"
        f"👤 {turno['cliente_nom']}\n\n"
        f"El horario quedó libre."
    )
    enviar_texto(tenant.whatsapp_dueno, msg)


# ─────────────────────────────────────────────
# Iniciar el hilo de recordatorios
# ─────────────────────────────────────────────

def iniciar_recordatorios() -> None:
    """
    Arranca el sistema de recordatorios en un hilo separado.
    No bloquea el servidor principal.
    Llamar una vez al iniciar app.py.
    """
    hilo = threading.Thread(target=check_recordatorios, daemon=True)
    hilo.start()
    print("[OK] Sistema de recordatorios iniciado (cada 10 min)")
