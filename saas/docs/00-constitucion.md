# Constitución del proyecto

Reglas que no se rompen por conveniencia, prisa ni "optimización". Si un cambio
las viola, no se despliega.

## 1. Dominio y datos

1. **Los pedidos del negocio viven en la hoja de Google Drive del negocio.**
   Es su registro oficial. El SaaS no se apropia de los datos ni los encierra.
2. **Postgres es el plano de control**, no el dueño de los pedidos: guarda
   tenants, usuarios, conexiones, sesiones, colas, facturación y una caché
   indexada de pedidos para velocidad. Si se pierde la caché, se reconstruye
   desde la hoja.
3. **Aislamiento estricto por `tenant_id`.** Toda tabla de negocio tiene
   `tenant_id`, toda consulta lo filtra y todo endpoint valida la membresía del
   usuario autenticado. Hay tests que intentan cruzar tenants y deben fallar.
4. **Los IDs de pedido no se reutilizan.** El contador vive en la hoja oculta
   `_meta` y solo avanza.
5. **Las fechas de negocio son fechas locales del negocio** (`YYYY-MM-DD`,
   zona horaria configurada por tenant, por defecto `America/Santiago`).
   Se almacenan como texto en la hoja (columnas con formato texto) y nunca se
   convierten con `new Date('YYYY-MM-DD')`, que interpreta UTC y desplaza el día.

## 2. Seguridad

6. **Los tokens de Google y las API Keys nunca salen del backend** ni se
   escriben en logs, respuestas de error, frontend o repositorio.
7. **Los refresh tokens se guardan cifrados en reposo** (AES-256-GCM con clave
   versionada fuera del repositorio). Sin cifrado no se persiste la conexión.
8. **Scope mínimo de Google:** `openid email profile` para login y
   `drive.file` para datos. No se pide `drive`, `spreadsheets` ni `calendar`
   salvo decisión explícita registrada como ADR.
9. **OpenWA se consume solo desde la red privada del backend.** El navegador
   habla con nuestra API, nunca con OpenWA.
10. **Webhooks entrantes (OpenWA, pagos) se verifican con firma o secreto
    compartido e idempotencia.** Un webhook repetido no ejecuta dos veces la
    misma acción.
11. **Nada de secretos en git.** `.env`, credenciales de Google, claves de
    cifrado y tokens viven en el gestor de secretos del entorno.
12. **Errores nunca silenciados.** Si la hoja no responde, la API devuelve un
    error tipado; no una lista vacía.

## 3. Consistencia y operación

13. **Toda escritura sobre la hoja de un tenant se serializa con un lock por
    tenant** (`lock:tenant:{id}`) y se hace en bloque (`batchUpdate`), no celda
    por celda.
14. **Las operaciones que escriben en la hoja son idempotentes** cuando el
    cliente envía `Idempotency-Key` (crear pedido, cambiar estado).
15. **Cada hoja tiene `schema_version`.** Cualquier cambio de columnas o
    pestañas requiere migración idempotente que no borra datos del negocio.
16. **Los envíos de WhatsApp pasan por una cola persistente** (`wa_outbox`),
    con reintentos, límite de tasa por sesión y registro del resultado.
17. **Cada tenant tiene límites de plan aplicados en el backend** (pedidos,
    mensajes, usuarios, sesiones), no solo en la interfaz.
18. **Respaldos:** Postgres con recuperación a un punto en el tiempo y copia
    periódica de las hojas de los negocios (con retención y cifrado definidos).

## 4. Ingeniería

19. **Stack fijado (propuesto hasta confirmación):** TypeScript, Node 24,
    Next.js, NestJS, Prisma, PostgreSQL 16, Redis 7 + BullMQ, Docker.
    Versiones pineadas en `package.json`. Dependencia nueva = justificación.
20. **Monolito modular primero.** Nada de microservicios, Kubernetes ni
    sobreingeniería hasta que el volumen lo exija.
21. **Validación en los bordes con Zod** (API y shared). Los tipos se derivan
    de los esquemas; no se duplican.
22. **Pruebas mínimas obligatorias:** unitarias de la lógica de pedidos y
    fechas, integración de aislamiento entre tenants, y un test del flujo de
    crear pedido que escriba en una hoja simulada.
23. **Idioma:** interfaz, documentación, comentarios, mensajes de error
    visibles y commits en español. Identificadores, claves de API, rutas y
    nombres de librerías en inglés.
24. **Cada decisión relevante se registra como ADR** en `docs/10-decisiones.md`
    (contexto, decisión, consecuencias, estado).
25. **Interfaz móvil primero para el panel del negocio** (se usa desde el
    celular en el local); panel SaaS pensado para escritorio.

## 5. Producto

26. **El negocio puede irse con sus datos:** exportar su hoja o simplemente
    quedarse con ella. La baja suspende el servicio, no borra su Drive.
27. **No se promete ni vende disponibilidad de WhatsApp oficial** mientras se
    use OpenWA; se informa el riesgo de bloqueo y se prepara la migración a la
    Cloud API oficial detrás de `WhatsAppProvider`.
28. **Sin funcionalidades de IA** en el MVP. Primero pedidos, agenda, WhatsApp
    y cobro que funcionen.
