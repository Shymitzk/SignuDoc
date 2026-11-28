# Firma mixta con AutoFirma: comprobación local

La revisión web deja elegir explícitamente entre «Firma mixta: AutoFirma obligatoria para el primer firmante» (política v2) y «Dejar que cada firmante elija cómo firmar» (política v3). En la [API pública](api.md#mixed-signing-with-autofirma), un `mixedSigning` sin `mode` conserva v2; `mixedSigning.mode: "each-signer-chooses"` activa v3. Ninguna opción modifica sobres ya enviados. Ambos modos admiten exactamente dos firmantes, en dos pasos distintos, sin aprobadores, por correo, fuera de Part 11 y con un PDF de origen sin firmas ni certificaciones PDF. En v2 el primer firmante debe usar AutoFirma y el segundo elige expresamente; en v3 cada parte elige al llegar su turno, sin opción preseleccionada.

Configurar `SIGNING_PROVIDER=autofirma`, `AUTOFIRMA_TEST_CERT_SHA256` y `MIXED_SIGNING_PROVIDER_USER_ID` (el ID exacto y estable de **una** cuenta verificada de SignuDoc; no su correo ni un ID elegido por el remitente). Sin esa vinculación no se pueden enviar sobres mixtos. El correo y el nombre del primer firmante deben coincidir con los de la cuenta; quedan congelados con el ID y la huella al enviar. El titular debe iniciar sesión en esa cuenta en el mismo navegador antes de consentir o firmar (también para firma simple en v3), y mantener la misma sesión desde el inicio del reto hasta volver de AutoFirma. Si cambia de cuenta, de sesión, de identidad o de huella antes de guardar la firma con certificado, se rechaza; no editar el sobre para eludirlo. El piloto anterior de un solo firmante no usa estos requisitos adicionales.

Para ofrecer al segundo firmante la opción de certificado, vincular su certificado público antes de enviar: SHA-256 del DER, 64 caracteres hexadecimales en minúsculas (sin dos puntos). Verificar por un canal independiente que esa huella corresponde al certificado del cliente. No pedir el PFX/P12 ni la clave privada. En esta versión la ruta de AutoFirma del navegador está pensada para RSA, en Chrome o Edge en Windows. Si el dispositivo no es compatible, abre el mismo enlace de la invitación en un ordenador Windows con AutoFirma instalada. No se inicia la sesión ni se fija el método en un dispositivo detectado como incompatible. La detección del navegador solo orienta sobre compatibilidad: no comprueba la identidad ni demuestra de antemano que AutoFirma o el certificado funcionen.

## Requisitos para validar ambos certificados

En una instalación de **pruebas**, además de la configuración del piloto, el operador configura rutas absolutas bajo su control:

- `MIXED_CERTIFICATE_OPENSSL_PATH`: ejecutable OpenSSL 3.x.
- `MIXED_CERTIFICATE_TRUST_ROOTS_PATH`: una raíz admitida, en PEM.
- `MIXED_CERTIFICATE_INTERMEDIATES_PATH`: como máximo un emisor intermedio admitido, en PEM, si existe.
- `MIXED_CERTIFICATE_CRLS_PATH`: listas de revocación completas, directas, aplicables a la cadena y vigentes, en PEM. Actualizar el archivo de forma atómica con las CRL más recientes antes de que caduquen.

La admisión usa la huella congelada, el nombre, el uso de firma, la cadena configurada y la revocación **en los dos turnos con certificado**, incluido el primero aunque el segundo solo tenga firma simple. No acepta certificados autofirmados de firmante, la coincidencia de nombre por sí sola, el almacén de confianza del sistema ni revocación desconocida. En esta versión, un certificado real fuera de la cadena admitida no se puede usar. La recopilación de evidencias de larga duración del PDF es posterior y no sustituye este control.

El correo del segundo firmante sale después de que se guarde la primera revisión válida. Su vista previa contiene esa revisión. En v3 se admiten las cuatro combinaciones: cada firma simple añade apariencias y un sello incremental de la instalación, no un certificado atribuido al firmante; cada firma con certificado propio añade su CMS. La preparación inicial normaliza únicamente el original sin firma, conservado en almacenamiento. El PDF final conserva íntegra, byte por byte, la primera revisión como prefijo. La auditoría registra el método efectivo de cada firmante.

En v3, la elección de AutoFirma y su sesión se guardan juntas, después de comprobar el dispositivo, la configuración de la instalación y preparar la revisión del PDF. El bloqueo del sobre serializa esa transacción con la confirmación simple: si se guarda primero la firma simple, el turno ya está cerrado. Una vez iniciado AutoFirma, los fallos, la cancelación o la caducidad de la sesión no permiten cambiar a firma simple; el firmante puede reintentar con el certificado vinculado. En v2, el segundo firmante conserva el comportamiento histórico: vence la vía que confirma primero la transacción de cierre.

## Despliegue y reversión sin perder el historial

`MIXED_SIGNING_V3_ISSUANCE=off` es la configuración inicial explícita **en todos los procesos**, también para el primer arranque en pruebas. Solo el valor exacto `on` habilita envíos nuevos con política v3; si falta la variable o tiene otro valor, queda apagado. Apagarlo oculta solo la opción v3 al preparar el envío. Un envío v3 nuevo por la web o API recibe `503`; no se cambia el borrador ni se envía una invitación. La API conserva el reintento idempotente de un envío ya confirmado. La v2 y los sobres v3 emitidos conservan su política, firmas, auditoría, lectura y descargas.

La migración `20261128160000_mixed_signing_writer_v2.sql` bloquea la creación de una política antigua, los cambios de identidad de firmantes y las escrituras de versión incompatible al crear sesiones, confirmar una firma o guardar la revisión/cierre. No convierte sobres v1 activos: los detecta y aborta. El marcador local a la transacción es un control de compatibilidad, no una separación de privilegios de PostgreSQL ni una garantía de lectura segura desde réplicas antiguas.

### Antes de emitir el primer v3

1. Cerrar el tráfico y detener todas las instancias y tareas que escriben. Revisar los sobres mixtos activos y resolver cualquier v1 activo con su versión compatible antes de migrar. Con las escrituras pausadas, tomar una copia consistente de PostgreSQL y del almacenamiento completo de documentos del mismo corte (originales, revisiones, PDF firmados y certificados; el volumen si `STORAGE_DRIVER=local`). Guardar las sumas SHA-256 y registrar el corte. No basta con copiar PostgreSQL.
2. Restaurar ambas copias en una BD y almacenamiento nuevos, aislados, con correo capturado y tareas salientes desactivadas. Confirmar que el servidor arranca, que coinciden recuentos/estados de sobres, que la cadena de auditoría se verifica y que los PDF de muestra (incluidos original, revisión y final cuando existan) abren y conservan sus SHA-256 y firmas. No restaurar sobre la instalación activa. Para restauraciones con la herramienta de [copia de SignuDoc](backup-and-restore.md), tener en cuenta que invalida los enlaces y las sesiones de firma previos.
3. Aplicar las migraciones y arrancar solo binarios compatibles con v2 y v3, sin coexistencia. `20261128170000_mixed_signing_writer_v3.sql` es aditiva: incorpora una columna y controles de escritura sin reescribir políticas históricas; mantiene las escrituras v2 y bloquea escritores v2 en sobres v3, **pero no protege las lecturas desde un binario antiguo**. Arrancar con `off`, comprobar que no se ofrece ni emite v3 y que v2 sigue funcionando. Habilitar v3 solo en un cambio separado tras la prueba aislada de abajo.
4. Antes del primer v3, solo considerar volver a `78fc686` si el corte y el historial de la instalación confirman que nunca se emitió uno (incluidos los ya purgados) y se comprobó que el binario anterior funciona con la migración aplicada sobre la copia aislada. Como control adicional, contar todas las filas v3, no solo los sobres `sent`: `SELECT status, count(*) FROM public.envelopes WHERE mixed_signing_policy->>'version' = '3' GROUP BY status;`. Ninguna fila no demuestra por sí sola que nunca hubo v3. No deshacer la migración ni restaurar una copia antigua sobre datos posteriores como parte de la reversión del binario.

### Después de emitir cualquier v3

No volver a `78fc686` ni a ningún binario que solo entienda v2, aunque todos los v3 estén terminados, caducados o anulados. Para frenar la emisión, pausar nuevas peticiones de envío, dejar que terminen las que están en curso, fijar `off` y reiniciar/recrear **todas** las instancias que atienden web y API con un binario compatible con v3. No retirar la configuración de AutoFirma, la cuenta vinculada ni la validación de certificados que necesitan los sobres ya enviados. Comprobar que una nueva emisión v3 se rechaza, que v2 sigue disponible y que el historial y los PDF previos mantienen la política y los métodos correctos. Ante un fallo del binario, corregir hacia delante o arrancar un binario de rescate compatible con v3. No borrar, degradar o reescribir políticas, eventos ni PDF, ni volver a una copia anterior al primer v3 para eludir la incompatibilidad.

Los logs operativos del modo mixto conservan el tipo de evento y referencias técnicas, no datos del certificado o identificadores de correo. Los valores de evidencia siguen en la auditoría protegida y el PDF autorizado. No habilitar volcados de parámetros o cuerpos de petición en el proxy, aplicación, colector o PostgreSQL; comprobar también la retención y acceso a esos logs.

## Pruebas aisladas

Usar un PostgreSQL dedicado cuyo nombre incluya `e2e`, correo `capture`, almacenamiento temporal y certificados/identidades sintéticos. No usar valores ni conexiones de producción. Comandos en un entorno de pruebas con `E2E_DATABASE_URL` y `BETTER_AUTH_SECRET` sintéticos:

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/provider-signing.dbtest.ts
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/services/{mixed-certificate-policy,pdf-revision,pdf-seal}.test.ts
npm run typecheck
npm run build
# Con AutoScript instalado (ver autofirma-pilot.md), Chromium de Playwright
# y E2E_DATABASE_URL apuntando a una base NUEVA en PostgreSQL aislado de loopback:
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON e2e/mixed-autofirma.mjs
```

Las pruebas automatizadas producen CMS con claves de prueba; no abren AutoFirma real. **Prueba manual requerida y no ejecutada aquí:** en una instalación aislada, sin conexiones ni credenciales de producción, arranca con `off`, verifica que v2 se envía y que v3 no se ofrece ni se admite. Habilita `on` por separado, emite sobres de prueba v3 y vuelve a `off` antes de firmarlos. Con AutoFirma real en Windows y certificados y CRL admitidos, prueba los dos métodos y ambos turnos, incluido el reintento del certificado y la emisión v2 con el interruptor apagado. Descarga los PDF y verifica, con un validador independiente, los ByteRange y firmas CMS de cada revisión, los certificados y la conservación íntegra de la primera revisión. Contrasta los métodos efectivos con la auditoría y comprueba su cadena. Registra el resultado de esta prueba y el de la restauración aislada antes de autorizar producción.
