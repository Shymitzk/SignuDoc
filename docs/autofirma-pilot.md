# Prueba de firma con AutoFirma

Este piloto está pensado para un firmante en Windows con Chrome o Edge y un
certificado RSA conocido. El enlace de SignuDoc solicita la firma del resumen
SHA-256 de la revisión que prepara el servidor. AutoFirma devuelve una firma
CAdES separada. SignuDoc comprueba la firma, el resumen, la vigencia, el nombre
y la huella del certificado antes de incorporarla al PDF como PAdES.

## Activación en pruebas

1. Ejecutar `node scripts/install-autofirma-script.mjs` antes de compilar. Instala
   el recurso oficial de [Cliente @firma](https://github.com/ctt-gob-es/clienteafirma)
   en `public/vendor/autofirma/`. El instalador comprueba el identificador
   del archivo descargado. La aplicación sirve el recurso desde su propio dominio.
2. Instalar [AutoFirma](https://firmaelectronica.gob.es/ciudadanos/descargas) en el
   ordenador del firmante y comprobar que reconoce su certificado.
3. Exportar solo la parte pública del certificado. Con un archivo DER, obtener
   su huella con
   `openssl x509 -in certificado.cer -inform DER -noout -fingerprint -sha256`.
   Introducir la huella sin el prefijo en `AUTOFIRMA_TEST_CERT_SHA256`.
4. Fijar `SIGNING_PROVIDER=autofirma` y configurar `APP_URL` con el origen HTTPS
   de la instancia de pruebas. Enviar un PDF de prueba a un solo firmante con
   su nombre tal como aparece en el certificado y seleccionar la modalidad
   avanzada de AutoFirma.

La ruta del piloto limita la conexión de AutoScript a cinco puertos WebSocket
en el ordenador del firmante. El certificado con su clave privada y la
contraseña se gestionan en el dispositivo del titular.

## Comprobaciones antes de ampliar el uso

- Completar una firma real con FNMT o DNIe y abrir el PDF en un lector con
  validación de firmas. Revisar que la evidencia del sobre indique AutoFirma
  y el certificado utilizado.
- Confirmar que el servidor rechaza un PDF o resumen distinto, un certificado
  diferente al aprobado, un nombre incorrecto y una sesión ya utilizada.
- El piloto usa la huella de un certificado de prueba como ancla. Para abrir
  el flujo a distintos firmantes se necesita una política de validación de
  certificados y revocación. El piloto no ofrece la opción cualificada.
