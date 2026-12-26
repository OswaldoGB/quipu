# Quipu Companion

Android 9 o posterior. Instala la APK firmada desde Movimientos → Conectar, genera una clave Android, vincula y activa los canales. Las notificaciones de Wallet y Mensajes de Google deben contener el texto y llegar individualmente. Algunas versiones de Android limitan el acceso de aplicaciones instaladas desde archivos. No se requiere acceso al historial de SMS.

La aplicación descarta los paquetes ajenos, resúmenes y mensajes incompatibles. Envía por HTTPS los campos extraídos al dominio de producción de Quipu. El permiso del sistema da acceso amplio a notificaciones. Android Keystore protege la clave local. La pantalla indica el último resultado cuando vuelves a abrirla. No hay cola sin conexión. Revoca la clave desde Quipu y el permiso en Android para desconectar.

## Compilar en Windows

Usa PowerShell 7 y la carpeta local del usuario %LOCALAPPDATA%/QuipuBuild. Extrae allí Microsoft JDK 17 (jdk-17*), Android SDK Platform 35 (android-35), Build Tools 35 (android-15). Coloca en esa carpeta los JAR de Maven Central kotlin-compiler y kotlin-stdlib 2.1.20, kotlin-reflect 1.6.10, trove4j 1.0.20200330, kotlinx-coroutines-core-jvm 1.8.0 y annotations 13.0. Ejecuta ./android/build.ps1. El compilador D8 de esa versión puede advertir sobre metadatos de Kotlin 2.1.

El primer build genera una firma local. Conserva quipu.jks y quipu.dpapi fuera del repositorio con respaldo seguro en la misma cuenta de Windows. Para actualizar conserva la firma e incrementa versionCode en AndroidManifest.xml. Compila FilterTest.kt con src/Filter.kt en la JVM para comprobar los filtros.
