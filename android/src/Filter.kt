package app.quipu.companion

object Filter {
    private val blocked = Regex("""(?i)\b(otp|c[oó]digo|pin|clave|token|contrase[nñ]a|cvv|seguridad|verificaci[oó]n|password|verification|rechazada|denegada|declinada|reversada|fallida)\b|(?:\d[ -]?){13,19}""")
    private val wallet = Regex("""(?i)([^@<>]{1,100}) (?:USD|[$]) *([0-9,.]+) (?:with|con) .{1,70}?[•*·x]{2,} *(\d{4})""")
    private val bac = Regex("""(?i)(?:Alertas PRF .{0,50}?)?(\d{4}: se ha realizado una compra USD *[0-9,.]+ en .{1,120}?) *(\d{4}/\d\d/\d\d \d\d:\d\d:\d\d)(?: *Inf\..*)?""")
    private val cus = Regex("""(?i)(Alerta de compra B\.CUSCATLAN con su Tarjeta de Cr[eé]dito (?:Adicional|Titular) \d{4} por USD *[0-9,.]+ en .{1,120}? el \d{4}-\d\d-\d\d \d{1,2}:\d\d)(?:\. Mas inf.*)?""")
    private val deposit = Regex("""(?i)^Ha recibido un abono a su CUENTA (?:DE )?(?:AHORROS?|CORRIENTE) por (?:USD|[$]) *([0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,2})?)(?= |$)""")
    private val dateTime = Regex("""(?i)\b(\d{4}-\d\d-\d\d|\d\d/\d\d/\d{4}) (?:a las )?(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?(?: *([AP])\.? *M\.?)?(?![\d:])""")
    private fun credit(text:String):String? {
        val amount=deposit.find(text)?.groupValues?.get(1) ?: return null
        val (date,h,m,s,ampm)=dateTime.find(text)?.destructured ?: return null
        if(h.toInt() !in (if(ampm.isEmpty()) 0..23 else 1..12) || m.toInt()>59 || (s.toIntOrNull()?:0)>59)return null
        val time=listOf(h,m,s.ifEmpty{"0"}).joinToString(":"){it.padStart(2,'0')}
        val suffix=if(ampm.isEmpty()) "" else " "+ampm.uppercase()+"M"
        return "Transfer365 Cuscatlán recibida Otro por USD $amount aplicada el $date $time$suffix"
    }
    private val transfer = Regex("""(?i)(BAC: Ha (?:enviado|recibido) Transfer365|Su Op\. Transfer365|Has recibido un abono) .{1,180}? (por (?:USD|[$]) *[0-9,.]+ (?:aplicada el|fue completada el|el) \d\d/\d\d/\d{4} \d{1,2}:\d\d:\d\d [AP]M(?: ha sido aplicada| a trav[eé]s de Transfer365)?\.?)""")
    private fun normalize(value:String)=value.replace(Regex("""[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]"""),"")
        .replace(Regex("""[\s\p{Z}]+""")," ").trim()
    fun isBacSender(title:String)=Regex("""(?:\+?503[ -]?)?6302[ -]?2620""").matches(normalize(title))
    fun extract(isWallet:Boolean,title:String,body:String):String? {
        val text=normalize(if(isWallet) "$title $body" else body)
        if(text.length>512 || blocked.containsMatchIn(text)) return null
        if(isWallet){
            val (_,amount,last)=wallet.matchEntire(text)?.destructured ?: return null
            return title.trim()+" USD"+amount+" con Tarjeta ••"+last
        }
        val sender=normalize(title).uppercase().replace(Regex("""[\s+-]"""),"").removePrefix("503")
        return when(sender){
            "63022620" -> if(isBacSender(title)) bac.matchEntire(text)?.let { it.groupValues[1].trimEnd()+" "+it.groupValues[2] } else null
            "B.CUSCATLAN" -> cus.matchEntire(text)?.groupValues?.get(1) ?: credit(text)
            "MULTIMONEY","76250003" -> {
                val (prefix,end)=transfer.matchEntire(text)?.destructured ?: return null
                if(prefix.startsWith("BAC",true)!=(sender=="76250003")) return null
                "$prefix cuenta $end"
            }
            else -> null
        }
    }
}
