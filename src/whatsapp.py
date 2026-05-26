"""
src/whatsapp.py — Módulo para enviar mensajes vía WhatsApp Cloud API (Meta).
Reemplaza al antiguo módulo de Twilio.
"""

import os
import requests

def enviar_texto(numero_destino: str, mensaje: str):
    token = os.getenv("WHATSAPP_TOKEN")
    phone_id = os.getenv("WHATSAPP_PHONE_ID")
    
    if not token or not phone_id:
        print("[ERROR] Faltan variables de entorno WHATSAPP_TOKEN o WHATSAPP_PHONE_ID")
        return {}
        
    url = f"https://graph.facebook.com/v18.0/{phone_id}/messages"
    
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json"
    }
    
    # Meta prefiere que los números no tengan el signo '+'
    numero_limpio = numero_destino.replace("+", "")
    
    data = {
        "messaging_product": "whatsapp",
        "to": numero_limpio,
        "type": "text",
        "text": {"body": mensaje}
    }
    
    try:
        respuesta = requests.post(url, headers=headers, json=data)
        respuesta.raise_for_status() # Lanza error si falla
        return respuesta.json()
    except requests.exceptions.RequestException as e:
        print(f"[ERROR] Error al enviar WhatsApp: {e}")
        if hasattr(e, 'response') and e.response is not None:
            print(f"[ERROR DETALLE]: {e.response.text}")
        return {}
