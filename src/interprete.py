"""
src/interprete.py — Interpreta respuestas en texto libre del cliente.

En vez de obligar al cliente a responder solo con números,
este módulo intenta entender lo que escribió y convertirlo
al índice correcto de la lista de opciones.

Ejemplos:
    "jueves"     → encuentra "jueves 16 de enero" en la lista → índice 1
    "las 9"      → encuentra "09:00" → índice 0
    "corte"      → encuentra "Corte de cabello" → índice 0
    "mañana"     → calcula la fecha de mañana
    "el 2"       → índice 1
    "segunda"    → índice 1
"""

from datetime import datetime, timedelta


# ─────────────────────────────────────────────
# Días de la semana en español
# ─────────────────────────────────────────────

DIAS_SEMANA = {
    "lunes":      0,
    "martes":     1,
    "miercoles":  2,
    "miércoles":  2,
    "jueves":     3,
    "viernes":    4,
    "sabado":     5,
    "sábado":     5,
    "domingo":    6,
}

ORDINALES = {
    "primero": 0, "primera": 0, "primer": 0,
    "segundo": 1, "segunda": 1,
    "tercero": 2, "tercera": 2, "tercer": 2,
    "cuarto":  3, "cuarta":  3,
    "quinto":  4, "quinta":  4,
}

HORAS_TEXTO = {
    "nueve":    "09:00",
    "diez":     "10:00",
    "once":     "11:00",
    "doce":     "12:00",
    "una":      "13:00",
    "dos":      "14:00",
    "tres":     "15:00",
    "cuatro":   "16:00",
    "cinco":    "17:00",
    "seis":     "18:00",
    "siete":    "19:00",
    "ocho":     "08:00",
}


# ─────────────────────────────────────────────
# Función principal
# ─────────────────────────────────────────────

def interpretar_eleccion(mensaje: str, opciones: list[str]) -> int | None:
    """
    Intenta encontrar a qué opción de la lista se refiere el mensaje.

    Args:
        mensaje: Lo que escribió el cliente. Ej: "jueves", "las 9", "corte"
        opciones: Lista de strings contra la que se compara.
                  Ej: ["Miércoles 15 de enero", "Jueves 16 de enero"]

    Returns:
        Índice (0-based) de la opción encontrada, o None si no encontró nada.
    """
    msg = mensaje.lower().strip()

    # 1. Número directo ("1", "2", "3")
    idx = _por_numero(msg, len(opciones))
    if idx is not None:
        return idx

    # 2. Ordinal ("primero", "segunda", "tercer")
    idx = _por_ordinal(msg)
    if idx is not None and idx < len(opciones):
        return idx

    # 3. Busca coincidencia parcial en las opciones
    idx = _por_coincidencia(msg, opciones)
    if idx is not None:
        return idx

    # 4. Día de la semana ("jueves", "el viernes")
    idx = _por_dia_semana(msg, opciones)
    if idx is not None:
        return idx

    # 5. Hora en texto ("las 9", "a las 10", "nueve")
    idx = _por_hora_texto(msg, opciones)
    if idx is not None:
        return idx

    return None


def interpretar_dia_libre(mensaje: str) -> str | None:
    """
    Interpreta referencias temporales libres y devuelve una fecha.

    Ejemplos:
        "mañana"         → "2025-01-16"
        "pasado mañana"  → "2025-01-17"
        "el lunes"       → próximo lunes
        "el 20"          → día 20 del mes actual

    Returns:
        String de fecha "YYYY-MM-DD" o None si no reconoció.
    """
    msg = mensaje.lower().strip()
    hoy = datetime.now()

    # Mañana
    if "mañana" in msg and "pasado" not in msg:
        return (hoy + timedelta(days=1)).strftime("%Y-%m-%d")

    # Pasado mañana
    if "pasado mañana" in msg or "pasado" in msg:
        return (hoy + timedelta(days=2)).strftime("%Y-%m-%d")

    # Hoy
    if msg in ["hoy", "esta tarde", "esta mañana"]:
        return hoy.strftime("%Y-%m-%d")

    # Día de la semana ("el jueves", "jueves")
    for nombre, num_dia in DIAS_SEMANA.items():
        if nombre in msg:
            dias_hasta = (num_dia - hoy.weekday()) % 7
            if dias_hasta == 0:
                dias_hasta = 7  # si hoy es ese día, va al próximo
            fecha = hoy + timedelta(days=dias_hasta)
            return fecha.strftime("%Y-%m-%d")

    # Día del mes ("el 20", "dia 15")
    import re
    match = re.search(r'\b(\d{1,2})\b', msg)
    if match:
        dia = int(match.group(1))
        if 1 <= dia <= 31:
            try:
                fecha = hoy.replace(day=dia)
                if fecha < hoy:
                    # Si ya pasó este mes, va al mes siguiente
                    if hoy.month == 12:
                        fecha = fecha.replace(year=hoy.year + 1, month=1)
                    else:
                        fecha = fecha.replace(month=hoy.month + 1)
                return fecha.strftime("%Y-%m-%d")
            except ValueError:
                pass

    return None


# ─────────────────────────────────────────────
# Funciones internas
# ─────────────────────────────────────────────

def _por_numero(msg: str, total: int) -> int | None:
    """Detecta si el mensaje es un número válido."""
    import re
    match = re.fullmatch(r'\d+', msg.strip())
    if match:
        n = int(match.group())
        if 1 <= n <= total:
            return n - 1
    return None


def _por_ordinal(msg: str) -> int | None:
    """Detecta ordinales como 'primero', 'segunda', etc."""
    for palabra, idx in ORDINALES.items():
        if palabra in msg:
            return idx
    return None


def _por_coincidencia(msg: str, opciones: list[str]) -> int | None:
    """
    Busca coincidencia parcial del mensaje en las opciones.
    Ej: "corte" matchea "Corte de cabello".
    """
    # Coincidencia exacta primero
    for i, op in enumerate(opciones):
        if msg == op.lower().strip():
            return i

    # Coincidencia parcial — el mensaje está contenido en la opción
    for i, op in enumerate(opciones):
        if msg in op.lower():
            return i

    # Coincidencia parcial — alguna palabra del mensaje está en la opción
    palabras = [p for p in msg.split() if len(p) > 3]
    for palabra in palabras:
        for i, op in enumerate(opciones):
            if palabra in op.lower():
                return i

    return None


def _por_dia_semana(msg: str, opciones: list[str]) -> int | None:
    """
    Detecta si el mensaje menciona un día de la semana
    y lo busca en las opciones de fechas.
    """
    for nombre_dia in DIAS_SEMANA:
        if nombre_dia in msg:
            for i, op in enumerate(opciones):
                if nombre_dia in op.lower():
                    return i
            # Si no matchea en opciones pero mencionó el día,
            # al menos devuelve None para que el flujo lo maneje
    return None


def _por_hora_texto(msg: str, opciones: list[str]) -> int | None:
    """
    Detecta referencias a horas en texto.
    Ej: "las 9", "a las 10 y media", "nueve"
    """
    import re

    # Hora numérica con "las" → "las 9", "a las 10"
    match = re.search(r'(?:las?\s+)?(\d{1,2})(?::(\d{2}))?\s*(?:hs|h|horas?)?', msg)
    if match:
        hora = int(match.group(1))
        mins = match.group(2) or "00"
        if 6 <= hora <= 22:
            hora_str = f"{hora:02d}:{mins}"
            for i, op in enumerate(opciones):
                if hora_str in op:
                    return i

    # Hora en palabras → "nueve", "diez"
    for palabra, hora_str in HORAS_TEXTO.items():
        if palabra in msg:
            for i, op in enumerate(opciones):
                if hora_str in op:
                    return i

    return None
