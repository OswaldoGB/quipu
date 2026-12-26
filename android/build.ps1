$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
$root=$PSScriptRoot
$d="$env:LOCALAPPDATA/QuipuBuild"
$env:JAVA_HOME=(Get-ChildItem "$d/jdk-17*" -Directory | Select-Object -First 1).FullName
$env:Path="$env:JAVA_HOME/bin;$d/android-15;$env:Path"
$platform="$d/android-35/android.jar"
$out="$d/build-$([guid]::NewGuid())"
New-Item -ItemType Directory "$out/res/drawable" -Force | Out-Null
Copy-Item "$root/../public/icons/app-192.png" "$out/res/drawable/quipu.png"
Push-Location $out
try {
java -cp "$d/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-reflect -no-stdlib -classpath "$platform;$d/kotlin-stdlib-2.1.20.jar" -d app.jar "$root/src"
aapt2 compile --dir res -o res.zip
aapt2 link -I $platform --manifest "$root/AndroidManifest.xml" -o base.apk res.zip
d8.bat --min-api 28 --lib $platform --output . app.jar "$d/kotlin-stdlib-2.1.20.jar"
jar uf base.apk classes.dex
zipalign -f 4 base.apk aligned.apk
$ks="$d/quipu.jks"
$pw="$d/quipu.dpapi"
if(!(Test-Path $ks)){
 if(Test-Path $pw){throw "Restore keystore"}
 $env:QUIPU_SIGN=[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
 ConvertTo-SecureString $env:QUIPU_SIGN -AsPlainText -Force | ConvertFrom-SecureString | Set-Content $pw
 keytool -genkeypair -keystore $ks -storepass:env QUIPU_SIGN -keypass:env QUIPU_SIGN -alias quipu -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Quipu Companion"
}else{
 $env:QUIPU_SIGN=[Net.NetworkCredential]::new('',(Get-Content $pw | ConvertTo-SecureString)).Password
}
apksigner.bat sign --ks $ks --ks-pass env:QUIPU_SIGN --out quipu.apk aligned.apk
apksigner.bat verify --verbose quipu.apk
Copy-Item quipu.apk "$root/../public/quipu.apk" -Force
}finally{ $env:QUIPU_SIGN=$null;Pop-Location }
