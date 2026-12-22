# MicroRuta Tarija

## Cómo subirlo a GitHub (desde una computadora)
1. Descomprime `microruta.zip`.
2. En tu repositorio: **Add file → Upload files**.
3. Arrastra TODO el contenido de la carpeta, incluidas las carpetas `vendor` e `icons`.
4. **Commit changes**. Espera unos minutos.

No borres `calibracion.json` ni `lineas_snap.json`: ya están en tu repositorio y no vienen en este paquete.
Revisa que los nombres no tengan cosas como ` (1)`.

## Qué puedes editar
- `config.js`: tu WhatsApp para recibir reportes (ej. `'59177000000'`) y el anuncio.
- `info.json`: tarifa y horarios por línea. Usa solo datos confirmados:
  `{"A":{"tarifa":"Bs …","primero":"06:00","ultimo":"22:00","frecuencia":"cada 10 min","nota":""}}`
- `lugares.json`: lugares para el buscador: `[{"n":"Mercado Central","ll":[-21.53,-64.73]}]`
  (para sacar las coordenadas, mantén presionado el punto en Google Maps).

## Recorridos grabados con GPS
1. Alguien toca **Grabar recorrido** dentro del micro y te envía el archivo con ↗.
2. Abre `?ajuste=1` → **Importar recorridos GPS** → elige los archivos → **Aplicar**.
3. Sube el `recorridos.json` descargado. Si ya tenías uno publicado, el nuevo lo incluye.

