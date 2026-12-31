package app.quipu.companion

import android.app.Notification
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Base64
import java.net.URL
import java.security.KeyStore
import java.util.concurrent.Executors
import javax.crypto.*
import javax.crypto.spec.GCMParameterSpec
import javax.net.ssl.HttpsURLConnection

val worker=Executors.newSingleThreadExecutor()
val Context.prefs get()=getSharedPreferences("companion",Context.MODE_PRIVATE)
private const val alias="quipu-android"
private fun secret():SecretKey {
    val ks=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
    return ks.getKey(alias,null) as? SecretKey ?: KeyGenerator.getInstance("AES","AndroidKeyStore").run {
        init(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build())
        generateKey()
    }
}
fun seal(key:String)=Cipher.getInstance("AES/GCM/NoPadding").run {
    init(Cipher.ENCRYPT_MODE,secret())
    Base64.encodeToString(iv+doFinal(key.toByteArray()),Base64.NO_WRAP)
}
private fun openKey(value:String)=Cipher.getInstance("AES/GCM/NoPadding").run {
    val bytes=Base64.decode(value,Base64.NO_WRAP)
    init(Cipher.DECRYPT_MODE,secret(),GCMParameterSpec(128,bytes,0,12))
    String(doFinal(bytes,12,bytes.size-12),Charsets.UTF_8)
}
fun send(key:String,source:String,text:String):Int {
    val conn=URL("https://casa-finanzas-six.vercel.app/api/captures").openConnection() as HttpsURLConnection
    return try {
        conn.instanceFollowRedirects=false
        conn.connectTimeout=10000
        conn.readTimeout=10000
        conn.requestMethod="POST"
        conn.doOutput=true
        conn.setRequestProperty("Authorization","Bearer $key")
        conn.setRequestProperty("X-Quipu-Source",source)
        conn.setRequestProperty("Content-Type","text/plain; charset=UTF-8")
        val data=text.toByteArray()
        conn.setFixedLengthStreamingMode(data.size)
        conn.outputStream.use{it.write(data)}
        conn.responseCode
    } finally {conn.disconnect()}
}

class Alerts:NotificationListenerService(){
    override fun onNotificationPosted(sbn:StatusBarNotification){
        val source=when(sbn.packageName){
            "com.google.android.apps.walletnfcrel" -> "wallet"
            "com.google.android.apps.messaging" -> "sms"
            else -> return
        }
        val saved=prefs.getString("key",null)?:return
        if(!prefs.getBoolean(source,false))return
        val n=sbn.notification
        if(n.flags and Notification.FLAG_GROUP_SUMMARY!=0)return
        val title=n.extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?:return
        val bac=source=="sms" && Filter.isBacSender(title)
        val message=if(bac) (n.extras.getParcelableArray(Notification.EXTRA_MESSAGES)?.lastOrNull() as? android.os.Bundle)?.getCharSequence("text") else null
        val body=message?:n.extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?:n.extras.getCharSequence(Notification.EXTRA_TEXT)
        val filtered=Filter.extract(source=="wallet",title,body?.toString().orEmpty())
        if(filtered==null){
            if(bac) prefs.edit().putString("last","SMS BAC · Formato no reconocido o mensaje incompleto · "+java.text.DateFormat.getDateTimeInstance(3,3).format(java.util.Date())).apply()
            return
        }
        val ctx=applicationContext
        worker.execute {
            if(ctx.prefs.getString("key",null)!=saved || !ctx.prefs.getBoolean(source,false))return@execute
            val status=runCatching{send(openKey(saved),source,filtered)}.getOrDefault(0)
            if(ctx.prefs.getString("key",null)!=saved)return@execute
            val result=when(status){
                204 -> "Recibido o repetido"
                401,403 -> "Vuelve a vincular"
                422 -> "Formato no reconocido"
                else -> "Sin enviar · revisa la conexión"
            }
            ctx.prefs.edit().putString("last",source.uppercase()+" · "+result+" · "+java.text.DateFormat.getDateTimeInstance(3,3).format(java.util.Date())).apply()
        }
    }
}
