# Sincronización con Google Apps Script

## Carpetas

- `app-script/` → copia sincronizada con el proyecto de Google (fuente de verdad).
  - `Codigo.js` → código del servidor (`gs`).
  - `Index.html` → interfaz.
  - `appsscript.json` → configuración del proyecto.
- `local-test/` → simulador para ver los cambios antes de publicar.
- `local-test/Index_local.html` → se genera, no se edita a mano.

## Proyecto

- Cuenta: `dragoneik2010@gmail.com`
- Script ID: `1P1QeSpSW2YYHehJY67XgzUExKvuZUPf5mBgkQNjd47zk0c7EvHFKA5FF`
- Config en `.clasp.json` (raíz del repo).

## Comandos

```powershell
# Traer lo último que esté en Google (cuidado: sobrescribe app-script/)
clasp pull

# Ver diferencias locales que se subirían
clasp status

# Subir cambios (con deployment @HEAD, se publican al instante)
clasp push

# Crear una versión inmutable en Apps Script
clasp create-version "descripcion del cambio"

# Listar versiones y deployments
clasp list-versions
clasp list-deployments

# Publicar / actualizar un deployment
clasp create-deployment -d "descripcion"
clasp update-deployment <deploymentId> -V <numeroVersion>
```

## Vista previa local

```powershell
# 1) Regenerar la vista previa desde app-script/Index.html
python local-test/preparar_local.py

# 2) Levantar el simulador
python local-test/servidor.py

# 3) Abrir http://localhost:8765
```

## Requisito

Tener activada la **Apps Script API** en https://script.google.com/home/usersettings
con la cuenta que administra el proyecto.

## Deployment de producción

- ID: `AKfycbyLQYdCNmDFone5G2vDllxgXip6LGihvp8LyOUlKEX9ym1RzYYPziMTQOo2eL2ketrClg`
- URL: https://script.google.com/macros/s/AKfycbyLQYdCNmDFone5G2vDllxgXip6LGihvp8LyOUlKEX9ym1RzYYPziMTQOo2eL2ketrClg/exec
- Versión publicada: **84** (estado Completado listo-para-entregar + aviso WhatsApp)
- Versión anterior: **83** (Configuración + OpenWA + etiquetas de estados)
- Respaldo previo a la sincronización: **82**

### Volver a una versión anterior

```powershell
clasp update-deployment AKfycbyLQYdCNmDFone5G2vDllxgXip6LGihvp8LyOUlKEX9ym1RzYYPziMTQOo2eL2ketrClg -V 81
```

## Aviso

El deployment `@HEAD` sirve siempre el último código: un `clasp push` cambia esa
publicación de inmediato. El deployment de producción está fijado a una versión, así
que solo cambia cuando se actualiza con `update-deployment`.
