"""
src/tenant.py — Gestor central de negocios (tenants).

Cada negocio que alquile el bot tiene su propia carpeta en /negocios/
con su configuración, productos, embeddings y QR independientes.

Uso:
    from src.tenant import get_tenant, listar_tenants, crear_tenant

    tenant = get_tenant("tienda_ana")
    print(tenant.nombre)         # "Tienda Ana"
    print(tenant.tigo_numero)    # "77712345"
    print(tenant.ruta_qr)        # "negocios/tienda_ana/qr_pago.png"
"""

import json
import os
from dataclasses import dataclass


NEGOCIOS_DIR = "negocios"


# ─────────────────────────────────────────────
# Clase Tenant — representa un negocio
# ─────────────────────────────────────────────

@dataclass
class Tenant:
    negocio_id:    str
    nombre:        str
    tigo_numero:   str
    tigo_titular:  str
    whatsapp:      str
    activo:        bool = True

    @property
    def carpeta(self) -> str:
        return os.path.join(NEGOCIOS_DIR, self.negocio_id)

    @property
    def ruta_config(self) -> str:
        return os.path.join(self.carpeta, "config.json")

    @property
    def ruta_productos(self) -> str:
        return os.path.join(self.carpeta, "productos.json")

    @property
    def ruta_embeddings(self) -> str:
        return os.path.join(self.carpeta, "embeddings.json")

    @property
    def ruta_qr(self) -> str:
        return os.path.join(self.carpeta, "qr_pago.png")

    def tiene_productos(self) -> bool:
        return os.path.exists(self.ruta_productos)

    def tiene_embeddings(self) -> bool:
        return os.path.exists(self.ruta_embeddings)

    def tiene_qr(self) -> bool:
        return os.path.exists(self.ruta_qr)

    def estado(self) -> dict:
        return {
            "negocio_id":       self.negocio_id,
            "nombre":           self.nombre,
            "activo":           self.activo,
            "tiene_productos":  self.tiene_productos(),
            "tiene_embeddings": self.tiene_embeddings(),
            "tiene_qr":         self.tiene_qr(),
        }


# ─────────────────────────────────────────────
# Cache en memoria de tenants ya cargados
# ─────────────────────────────────────────────

_cache_tenants: dict[str, Tenant] = {}


# ─────────────────────────────────────────────
# Funciones principales
# ─────────────────────────────────────────────

def get_tenant(negocio_id: str, usar_cache: bool = True) -> Tenant | None:
    """
    Carga y devuelve el tenant por su ID.
    Devuelve None si no existe o está inactivo.
    """
    global _cache_tenants

    if usar_cache and negocio_id in _cache_tenants:
        return _cache_tenants[negocio_id]

    config_path = os.path.join(NEGOCIOS_DIR, negocio_id, "config.json")
    if not os.path.exists(config_path):
        return None

    with open(config_path, encoding="utf-8") as f:
        data = json.load(f)

    tenant = Tenant(
        negocio_id   = data.get("negocio_id", negocio_id),
        nombre       = data.get("nombre", "Sin nombre"),
        tigo_numero  = data.get("tigo_numero", ""),
        tigo_titular = data.get("tigo_titular", ""),
        whatsapp     = data.get("whatsapp", ""),
        activo       = data.get("activo", True),
    )

    if not tenant.activo:
        return None

    _cache_tenants[negocio_id] = tenant
    return tenant


def get_tenant_por_whatsapp(numero_whatsapp: str) -> Tenant | None:
    """
    Busca un tenant por su número de WhatsApp.
    Útil cuando el webhook recibe un mensaje y necesita saber a qué negocio pertenece.
    """
    for negocio_id in listar_tenant_ids():
        tenant = get_tenant(negocio_id)
        if tenant and tenant.whatsapp == numero_whatsapp:
            return tenant
    return None


def listar_tenants() -> list[Tenant]:
    """
    Devuelve la lista de todos los tenants activos.
    """
    tenants = []
    for negocio_id in listar_tenant_ids():
        tenant = get_tenant(negocio_id)
        if tenant:
            tenants.append(tenant)
    return tenants


def listar_tenant_ids() -> list[str]:
    """
    Devuelve los IDs de todas las carpetas en /negocios/
    """
    if not os.path.exists(NEGOCIOS_DIR):
        return []
    return [
        d for d in os.listdir(NEGOCIOS_DIR)
        if os.path.isdir(os.path.join(NEGOCIOS_DIR, d))
    ]


def crear_tenant(
    negocio_id:   str,
    nombre:       str,
    tigo_numero:  str,
    tigo_titular: str,
    whatsapp:     str,
) -> Tenant:
    """
    Crea un nuevo tenant: carpeta + config.json + productos.json vacío.

    Args:
        negocio_id:   Identificador único, sin espacios. Ej: "tienda_ana"
        nombre:       Nombre del negocio. Ej: "Tienda Ana"
        tigo_numero:  Número Tigo Money. Ej: "77712345"
        tigo_titular: Nombre del titular de Tigo Money
        whatsapp:     Número WhatsApp con código de país. Ej: "+59177712345"

    Returns:
        El Tenant creado
    """
    carpeta = os.path.join(NEGOCIOS_DIR, negocio_id)
    os.makedirs(carpeta, exist_ok=True)

    config = {
        "negocio_id":   negocio_id,
        "nombre":       nombre,
        "tigo_numero":  tigo_numero,
        "tigo_titular": tigo_titular,
        "whatsapp":     whatsapp,
        "activo":       True,
    }

    config_path = os.path.join(carpeta, "config.json")
    with open(config_path, "w", encoding="utf-8") as f:
        json.dump(config, f, ensure_ascii=False, indent=2)

    # Crea productos.json vacío si no existe
    productos_path = os.path.join(carpeta, "productos.json")
    if not os.path.exists(productos_path):
        with open(productos_path, "w", encoding="utf-8") as f:
            json.dump([], f)

    print(f"[OK] Tenant '{negocio_id}' creado en '{carpeta}'")

    tenant = get_tenant(negocio_id, usar_cache=False)
    return tenant


def desactivar_tenant(negocio_id: str) -> bool:
    """
    Desactiva un tenant (no lo elimina, solo lo marca como inactivo).
    """
    tenant = get_tenant(negocio_id, usar_cache=False)
    if not tenant:
        return False

    with open(tenant.ruta_config, encoding="utf-8") as f:
        data = json.load(f)

    data["activo"] = False

    with open(tenant.ruta_config, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

    # Limpia cache
    _cache_tenants.pop(negocio_id, None)
    print(f"[OK] Tenant '{negocio_id}' desactivado.")
    return True


# ─────────────────────────────────────────────
# Prueba desde consola
# ─────────────────────────────────────────────

if __name__ == "__main__":
    tenants = listar_tenants()
    if not tenants:
        print("No hay tenants registrados.")
        print("Ejecutá: python scripts/registrar_negocio.py")
    else:
        print(f"{len(tenants)} negocio(s) registrado(s):\n")
        for t in tenants:
            estado = t.estado()
            qr  = "✅" if estado["tiene_qr"]         else "❌"
            emb = "✅" if estado["tiene_embeddings"]  else "❌"
            prod= "✅" if estado["tiene_productos"]   else "❌"
            print(f"  [{t.negocio_id}] {t.nombre}")
            print(f"    Tigo: {t.tigo_numero} | WhatsApp: {t.whatsapp}")
            print(f"    Productos {prod} | Embeddings {emb} | QR {qr}")
            print()
