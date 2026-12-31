package app.quipu.companion
fun main(){
    check(Filter.extract(true,"CAFÉ","$5.70 with Crédito Dorada ••1234")=="CAFÉ USD5.70 con Tarjeta ••1234")
    check(Filter.extract(false,"B.CUSCATLAN","Alerta de compra B.CUSCATLAN con su Tarjeta de Credito Titular 1234 por USD6.64 en Restaurante el 2026-12-19 8:41. Mas inf. 22122000")!=null)
    check(Filter.extract(false,"+503 6302 2620","Alertas PRF MASTERCARD Adicional 1234: se ha realizado una compra USD 15.00 en Tienda 2026/12/24 07:43:25 Inf. https://example.com")?.endsWith("07:43:25")==true)
    val sms="Has recibido un abono a Cuenta De Ahorro de Banco Agricola de Persona por $10.00 el 23/12/2026 09:12:20 AM a traves de Transfer365."
    check(Filter.extract(false,"MultiMoney",sms)?.contains("Persona")==false)
    check(Filter.extract(false,"Otro",sms)==null)
    check(Filter.extract(false,"MultiMoney",sms+" OTP 123456")==null)
    check(Filter.extract(false,"7625 0003","BAC: Ha enviado Transfer365 AHORRO xxxx a Persona por USD 450.00 fue completada el 15/12/2026 09:08:42 PM")!=null)
    val deposit="Ha recibido un abono a su CUENTA DE AHORRO por USD 28.32 el 2026-12-26 13:09. Mas inf. 22122000"
    check(Filter.extract(false,"B.CUSCATLAN",deposit)=="Transfer365 Cuscatlán recibida Otro por USD 28.32 aplicada el 2026-12-26 13:09:00")
    check(Filter.extract(false,"Otro",deposit)==null)
    check(Filter.extract(false,"B.CUSCATLAN",deposit.replace("28.32","2…"))==null)
    check(Filter.extract(false,"B.CUSCATLAN",deposit+" PIN")==null)
    val bac="Alertas PRF MASTERCARD Adicional 1234: se ha realizado una compra USD 21.94 en DESP FAMILIAR SAN JACI 2026/12/31 13:50:34 Inf. https://example.com"
    val expected="1234: se ha realizado una compra USD 21.94 en DESP FAMILIAR SAN JACI 2026/12/31 13:50:34"
    check(Filter.extract(false,"6302 2620",bac)==expected)
    check(Filter.extract(false,"6302\u00a02620",bac)==expected)
    check(Filter.extract(false,"\u200e+503 6302 2620",bac.replace("JACI ","JACI"))==expected)
    check(Filter.extract(false,"6302 2620",bac+" OTP 000000")==null)
    check(Filter.extract(false,"Otro",bac)==null)
    println("OK")
}
