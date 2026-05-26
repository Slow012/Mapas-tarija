"""
src/turnos.py — Motor de gestión de turnos.

Maneja disponibilidad, reservas, cancelaciones y reprogramaciones.
Cada negocio tiene su propio archivo turnos.json y agenda.json.

Estructura de archivos por negocio:
    negocios/dr_lopez/
        config.json       ← incluye tipo: "turnos"
        servicios.json    ← lista de servicios con duración
        agenda.json       ← disponibilidad del profesional
        turnos.json       ← turnos reservados
"""

import json
import os
from datetime import datetime, timedelta
from src.tenant import Tenant


# ─────────────────────────────────────────────
# Rutas de archivos por tenant
# ─────────────────────────────────────────────

def ruta_servicios(tenant: Tenant) -> str:
    return os.path.join(tenant.carpeta, "servicios.json")

def ruta_agenda(tenant: Tenant) -> str:
    return os.path.join(tenant.carpeta, "agenda.json")

def ruta_turnos(tenant: Tenant) -> str:
    return os.path.join(tenant.carpeta, "turnos.json")


# ─────────────────────────────────────────────
# Servicios — lo que ofrece el negocio
# ─────────────────────────────────────────────

def get_servicios(tenant: Tenant) -> list[dict]:
    """
    Carga los servicios del negocio.

    Estructura de servicios.json:
    [
        {"id": "1", "nombre": "Corte de cabello", "duracion": 30, "precio": "50 Bs"},
        {"id": "2", "nombre": "Coloración",       "duracion": 90, "precio": "200 Bs"},
    ]
    """
    ruta = ruta_servicios(tenant)
    if not os.path.exists(ruta):
        return []
    with open(ruta, encoding="utf-8") as f:
        return json.load(f)


def formatear_servicios(servicios: list[dict]) -> str:
    """Convierte la lista de servicios en texto para WhatsApp."""
    if not servicios:
        return "No hay servicios configurados."
    lineas = []
    for i, s in enumerate(servicios, 1):
        lineas.append(
            f"{i}. *{s['nombre']}*\n"
            f"   ⏱ {s['duracion']} min — 💰 {s.get('precio','Consultar')}"
        )
    return "\n\n".join(lineas)


# ─────────────────────────────────────────────
# Agenda — disponibilidad del profesional
# ─────────────────────────────────────────────

def get_agenda(tenant: Tenant) -> dict:
    """
    Carga la agenda de disponibilidad.

    Estructura de agenda.json:
    {
        "dias": {
            "lunes":    {"activo": true,  "inicio": "09:00", "fin": "18:00"},
            "martes":   {"activo": true,  "inicio": "09:00", "fin": "18:00"},
            "miercoles":{"activo": false, "inicio": "09:00", "fin": "13:00"},
            "jueves":   {"activo": true,  "inicio": "14:00", "fin": "19:00"},
            "viernes":  {"activo": true,  "inicio": "09:00", "fin": "18:00"},
            "sabado":   {"activo": true,  "inicio": "09:00", "fin": "13:00"},
            "domingo":  {"activo": false, "inicio": "09:00", "fin": "13:00"}
        },
        "excepciones": {
            "2025-12-25": {"activo": false},
            "2025-01-15": {"activo": true, "inicio": "10:00", "fin": "14:00"}
        }
    }
    """
    ruta = ruta_agenda(tenant)
    if not os.path.exists(ruta):
        return {"dias": {}, "excepciones": {}}
    with open(ruta, encoding="utf-8") as f:
        return json.load(f)


DIAS_ES = {
    0: "lunes", 1: "martes", 2: "miercoles",
    3: "jueves", 4: "viernes", 5: "sabado", 6: "domingo"
}

DIAS_DISPLAY = {
    "lunes": "Lunes", "martes": "Martes", "miercoles": "Miércoles",
    "jueves": "Jueves", "viernes": "Viernes", "sabado": "Sábado", "domingo": "Domingo"
}


def get_config_dia(agenda: dict, fecha: datetime) -> dict | None:
    """
    Devuelve la configuración de un día específico.
    Las excepciones tienen prioridad sobre los días de semana.
    """
    fecha_str = fecha.strftime("%Y-%m-%d")
    nombre_dia = DIAS_ES[fecha.weekday()]

    # Primero revisa excepciones
    if fecha_str in agenda.get("excepciones", {}):
        exc = agenda["excepciones"][fecha_str]
        if not exc.get("activo", False):
            return None
        return exc

    # Luego revisa días de semana
    config = agenda.get("dias", {}).get(nombre_dia, {})
    if not config.get("activo", False):
        return None
    return config


# ─────────────────────────────────────────────
# Turnos reservados
# ─────────────────────────────────────────────

def get_turnos(tenant: Tenant) -> list[dict]:
    """
    Carga todos los turnos reservados.

    Estructura de turnos.json:
    [
        {
            "id":          "20250115-090000-59177712345",
            "cliente_num": "+59177712345",
            "cliente_nom": "Juan",
            "servicio_id": "1",
            "servicio":    "Corte de cabello",
            "fecha":       "2025-01-15",
            "hora_inicio": "09:00",
            "hora_fin":    "09:30",
            "estado":      "confirmado",
            "creado":      "2025-01-14T15:30:00"
        }
    ]
    """
    ruta = ruta_turnos(tenant)
    if not os.path.exists(ruta):
        return []
    with open(ruta, encoding="utf-8") as f:
        return json.load(f)


def guardar_turnos(tenant: Tenant, turnos: list[dict]) -> None:
    with open(ruta_turnos(tenant), "w", encoding="utf-8") as f:
        json.dump(turnos, f, ensure_ascii=False, indent=2)


# ─────────────────────────────────────────────
# Calcular horarios disponibles
# ─────────────────────────────────────────────

def get_horarios_disponibles(
    tenant: Tenant,
    fecha: datetime,
    duracion_min: int,
) -> list[str]:
    """
    Calcula los horarios libres para una fecha y duración dadas.

    Args:
        tenant:       El negocio
        fecha:        Día a consultar
        duracion_min: Duración del servicio en minutos

    Returns:
        Lista de horarios disponibles como strings "HH:MM"
    """
    agenda = get_agenda(tenant)
    config = get_config_dia(agenda, fecha)

    if not config:
        return []

    # Rango horario del día
    inicio = datetime.strptime(config["inicio"], "%H:%M")
    fin    = datetime.strptime(config["fin"],    "%H:%M")

    # Turnos ya reservados ese día
    fecha_str = fecha.strftime("%Y-%m-%d")
    turnos = get_turnos(tenant)
    ocupados = [
        t for t in turnos
        if t["fecha"] == fecha_str and t["estado"] != "cancelado"
    ]

    # Genera slots cada 30 min dentro del horario
    slots = []
    slot = inicio
    while slot + timedelta(minutes=duracion_min) <= fin:
        slot_fin = slot + timedelta(minutes=duracion_min)

        # Verifica que el slot no se superponga con ningún turno ocupado
        libre = True
        for t in ocupados:
            t_inicio = datetime.strptime(t["hora_inicio"], "%H:%M")
            t_fin    = datetime.strptime(t["hora_fin"],    "%H:%M")

            # Hay superposición si los rangos se solapan
            if not (slot_fin <= t_inicio or slot >= t_fin):
                libre = False
                break

        if libre:
            slots.append(slot.strftime("%H:%M"))

        slot += timedelta(minutes=30)

    return slots


def get_proximos_dias_disponibles(
    tenant: Tenant,
    duracion_min: int,
    dias_adelante: int = 7,
) -> list[dict]:
    """
    Busca los próximos días que tienen al menos un horario libre.

    Returns:
        Lista de dicts con fecha y horarios disponibles.
        Ej: [{"fecha": "2025-01-15", "display": "Miércoles 15 de enero", "horarios": ["09:00","09:30"]}]
    """
    resultados = []
    hoy = datetime.now()

    for i in range(1, dias_adelante + 1):
        dia = hoy + timedelta(days=i)
        horarios = get_horarios_disponibles(tenant, dia, duracion_min)
        if horarios:
            resultados.append({
                "fecha":    dia.strftime("%Y-%m-%d"),
                "display":  formatear_fecha(dia),
                "horarios": horarios,
            })
        if len(resultados) >= 3:
            break

    return resultados


def formatear_fecha(fecha: datetime) -> str:
    meses = ["enero","febrero","marzo","abril","mayo","junio",
             "julio","agosto","septiembre","octubre","noviembre","diciembre"]
    dia_nombre = DIAS_DISPLAY[DIAS_ES[fecha.weekday()]]
    return f"{dia_nombre} {fecha.day} de {meses[fecha.month - 1]}"


# ─────────────────────────────────────────────
# Crear / cancelar / reprogramar turnos
# ─────────────────────────────────────────────

def crear_turno(
    tenant: Tenant,
    cliente_num: str,
    cliente_nom: str,
    servicio: dict,
    fecha_str: str,
    hora_inicio: str,
) -> dict:
    """
    Crea un nuevo turno y lo guarda en turnos.json.
    """
    hora_ini_dt = datetime.strptime(hora_inicio, "%H:%M")
    hora_fin_dt = hora_ini_dt + timedelta(minutes=servicio["duracion"])
    hora_fin    = hora_fin_dt.strftime("%H:%M")

    turno_id = f"{fecha_str.replace('-','')}-{hora_inicio.replace(':','')}-{cliente_num.replace('+','')}"

    turno = {
        "id":          turno_id,
        "cliente_num": cliente_num,
        "cliente_nom": cliente_nom,
        "servicio_id": servicio["id"],
        "servicio":    servicio["nombre"],
        "duracion":    servicio["duracion"],
        "fecha":       fecha_str,
        "hora_inicio": hora_inicio,
        "hora_fin":    hora_fin,
        "estado":      "confirmado",
        "creado":      datetime.now().isoformat(),
    }

    turnos = get_turnos(tenant)
    turnos.append(turno)
    guardar_turnos(tenant, turnos)

    return turno


def cancelar_turno(tenant: Tenant, turno_id: str) -> bool:
    """Cancela un turno por su ID."""
    turnos = get_turnos(tenant)
    for t in turnos:
        if t["id"] == turno_id:
            t["estado"] = "cancelado"
            guardar_turnos(tenant, turnos)
            return True
    return False


def get_turnos_cliente(tenant: Tenant, cliente_num: str) -> list[dict]:
    """Devuelve los turnos activos de un cliente específico."""
    hoy = datetime.now().strftime("%Y-%m-%d")
    turnos = get_turnos(tenant)
    return [
        t for t in turnos
        if t["cliente_num"] == cliente_num
        and t["estado"] == "confirmado"
        and t["fecha"] >= hoy
    ]


# ─────────────────────────────────────────────
# Formatear mensajes
# ─────────────────────────────────────────────

def formatear_turno(turno: dict) -> str:
    """Convierte un turno en texto legible para WhatsApp."""
    fecha_dt = datetime.strptime(turno["fecha"], "%Y-%m-%d")
    return (
        f"📅 *{formatear_fecha(fecha_dt)}*\n"
        f"⏰ {turno['hora_inicio']} hs\n"
        f"✂️ {turno['servicio']}\n"
        f"🆔 Código: `{turno['id'][-8:]}`"
    )


def formatear_horarios_disponibles(dias: list[dict]) -> str:
    """Convierte los días disponibles en texto para WhatsApp."""
    if not dias:
        return "No hay turnos disponibles en los próximos días."

    lineas = []
    num = 1
    for dia in dias:
        lineas.append(f"📅 *{dia['display']}*")
        for h in dia["horarios"][:4]:  # máximo 4 horarios por día
            lineas.append(f"  {num}. {h} hs")
            num += 1
        lineas.append("")

    return "\n".join(lineas).strip()
