"""
src/calendario.py — Sincronización con Google Calendar.

Cuando se crea o cancela un turno, lo refleja en el Google Calendar
del dueño del negocio para que lo vea desde su celular.

Requiere:
    pip install google-api-python-client google-auth

Configuración por negocio:
    negocios/dr_lopez/google_credentials.json  ← credenciales OAuth
    negocios/dr_lopez/google_token.json        ← token generado
"""

import os
import json
from datetime import datetime, timedelta
from src.tenant import Tenant


def ruta_credentials(tenant: Tenant) -> str:
    return os.path.join(tenant.carpeta, "google_credentials.json")

def ruta_token(tenant: Tenant) -> str:
    return os.path.join(tenant.carpeta, "google_token.json")


def _get_service(tenant: Tenant):
    """
    Obtiene el servicio autenticado de Google Calendar.
    Devuelve None si no hay credenciales configuradas.
    """
    try:
        from google.oauth2.credentials import Credentials
        from google.auth.transport.requests import Request
        from googleapiclient.discovery import build

        token_path = ruta_token(tenant)
        creds_path = ruta_credentials(tenant)

        if not os.path.exists(creds_path):
            print(f"[WARN] No hay Google credentials para '{tenant.negocio_id}'")
            return None

        creds = None
        if os.path.exists(token_path):
            creds = Credentials.from_authorized_user_file(
                token_path,
                scopes=["https://www.googleapis.com/auth/calendar"]
            )

        if not creds or not creds.valid:
            if creds and creds.expired and creds.refresh_token:
                creds.refresh(Request())
                with open(token_path, "w") as f:
                    f.write(creds.to_json())
            else:
                print(f"[WARN] Token expirado para '{tenant.negocio_id}'. Re-autenticar.")
                return None

        return build("calendar", "v3", credentials=creds)

    except ImportError:
        print("[WARN] google-api-python-client no instalado.")
        print("       pip install google-api-python-client google-auth")
        return None
    except Exception as e:
        print(f"[ERROR] Google Calendar: {e}")
        return None


# ─────────────────────────────────────────────
# Crear evento en Google Calendar
# ─────────────────────────────────────────────

def crear_evento(tenant: Tenant, turno: dict) -> str | None:
    """
    Crea un evento en Google Calendar cuando se confirma un turno.

    Args:
        tenant: El negocio
        turno:  Dict del turno creado

    Returns:
        ID del evento en Google Calendar, o None si falló.
    """
    service = _get_service(tenant)
    if not service:
        return None

    try:
        # Construye el datetime completo
        fecha     = turno["fecha"]
        h_inicio  = turno["hora_inicio"]
        h_fin     = turno["hora_fin"]

        dt_inicio = f"{fecha}T{h_inicio}:00"
        dt_fin    = f"{fecha}T{h_fin}:00"

        evento = {
            "summary": f"{turno['servicio']} — {turno['cliente_nom']}",
            "description": (
                f"Cliente: {turno['cliente_nom']}\n"
                f"WhatsApp: {turno['cliente_num']}\n"
                f"Servicio: {turno['servicio']}\n"
                f"Código: {turno['id'][-8:]}"
            ),
            "start": {"dateTime": dt_inicio, "timeZone": "America/La_Paz"},
            "end":   {"dateTime": dt_fin,    "timeZone": "America/La_Paz"},
            "reminders": {
                "useDefault": False,
                "overrides": [
                    {"method": "popup", "minutes": 60},
                    {"method": "popup", "minutes": 15},
                ],
            },
        }

        resultado = service.events().insert(
            calendarId="primary",
            body=evento,
        ).execute()

        evento_id = resultado.get("id")
        print(f"[OK] Evento creado en Google Calendar: {evento_id}")
        return evento_id

    except Exception as e:
        print(f"[ERROR] No se pudo crear evento en Calendar: {e}")
        return None


# ─────────────────────────────────────────────
# Cancelar evento en Google Calendar
# ─────────────────────────────────────────────

def cancelar_evento(tenant: Tenant, evento_id: str) -> bool:
    """
    Elimina un evento de Google Calendar cuando se cancela un turno.
    """
    service = _get_service(tenant)
    if not service or not evento_id:
        return False

    try:
        service.events().delete(
            calendarId="primary",
            eventId=evento_id,
        ).execute()
        print(f"[OK] Evento eliminado de Google Calendar: {evento_id}")
        return True
    except Exception as e:
        print(f"[ERROR] No se pudo eliminar evento: {e}")
        return False


# ─────────────────────────────────────────────
# Setup inicial — autenticar Google Calendar
# ─────────────────────────────────────────────

def setup_google_calendar(tenant: Tenant) -> bool:
    """
    Autentica Google Calendar para un negocio por primera vez.
    Abre el navegador para que el dueño autorice el acceso.

    Ejecutar una vez por negocio:
        from src.calendario import setup_google_calendar
        from src.tenant import get_tenant
        tenant = get_tenant("dr_lopez")
        setup_google_calendar(tenant)
    """
    try:
        from google_auth_oauthlib.flow import InstalledAppFlow
        from google.oauth2.credentials import Credentials

        creds_path = ruta_credentials(tenant)
        token_path = ruta_token(tenant)

        if not os.path.exists(creds_path):
            print(f"[ERROR] Falta '{creds_path}'")
            print("  1. Entrá a console.cloud.google.com")
            print("  2. Creá un proyecto → APIs → Google Calendar API → Habilitar")
            print("  3. Credenciales → OAuth 2.0 → Descargar JSON")
            print(f"  4. Guardalo como '{creds_path}'")
            return False

        flow = InstalledAppFlow.from_client_secrets_file(
            creds_path,
            scopes=["https://www.googleapis.com/auth/calendar"]
        )
        creds = flow.run_local_server(port=0)

        with open(token_path, "w") as f:
            f.write(creds.to_json())

        print(f"[OK] Google Calendar configurado para '{tenant.nombre}'")
        print(f"     Token guardado en '{token_path}'")
        return True

    except ImportError:
        print("[ERROR] Instalá: pip install google-auth-oauthlib")
        return False
    except Exception as e:
        print(f"[ERROR] {e}")
        return False
