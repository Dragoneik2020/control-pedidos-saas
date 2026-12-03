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

## Aviso

El deployment `@HEAD` sirve siempre el último código: un `clasp push` cambia la app
publicada de inmediato. Para probar sin afectar a los usuarios, crear una versión y
actualizar un deployment versionado.
