import os
from dotenv import load_dotenv
load_dotenv()

import logging
from flask import Flask, request, jsonify
from app_turnos import procesar_mensaje_bot


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s — %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger("app")

app = Flask(__name__)


@app.route("/webhook", methods=["POST"])
def recibir_mensajes():
    """Twilio manda los mensajes acá como form data."""
    try:
        tipo = request.form.get("MessageType", "text")

        if tipo != "text":
            log.info("Mensaje ignorado (tipo: %s)", tipo)
            return "", 204

        texto  = request.form.get("Body", "").strip()
        numero = request.form.get("From", "").replace("whatsapp:", "").strip()

        if not texto or not numero:
            log.warning("Mensaje sin body o número.")
            return "", 204

        log.info("📩 %s: %r", numero, texto)
        procesar_mensaje_bot(texto, numero)

    except Exception as e:
        log.error("Error procesando mensaje: %s", e, exc_info=True)

    # Twilio espera 200 con TwiML vacío o simplemente 204
    return "", 204


@app.route("/healthz", methods=["GET"])
def healthz():
    """Health check."""
    return jsonify({"status": "ok"}), 200


if __name__ == "__main__":
    port  = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_DEBUG", "false").lower() == "true"
    log.info("Servidor en puerto %d (debug=%s)", port, debug)
    app.run(host="0.0.0.0", port=port, debug=debug)