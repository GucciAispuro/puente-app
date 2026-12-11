<#
.SYNOPSIS
  Deja una PC con Windows lista para ser el anfitrion de Puente: siempre
  encendida, con la sesion abierta, y con Puente, Tailscale, la pantalla remota
  y Hermes funcionando.

.DESCRIPTION
  Cada paso revisa primero como esta la maquina y solo cambia lo que falta, asi
  que se puede correr las veces que haga falta. Con -Simular no cambia nada:
  solo dice que haria.

  Hay que correrlo en una consola de PowerShell abierta como administrador, con
  el mismo usuario que va a usar la PC.

  Lo que NO hace, porque necesita tu contrasena o tu decision:
    - Iniciar sesion en Windows automaticamente al encender (ver el README).
    - Iniciar sesion en Claude Code y en Tailscale.
    - Instalar una pantalla virtual si la PC no tiene monitor.

.NOTES
  Los textos van sin acentos a proposito: Windows PowerShell 5.1 lee mal los
  archivos UTF-8 sin marca de orden de bytes, y un caracter mal leido puede
  romper el script entero.

.PARAMETER Ruta
  Carpeta del repositorio de Puente. Por defecto, la carpeta que contiene a
  scripts\.

.PARAMETER Puerto
  Puerto de Puente. Por defecto 4517.

.PARAMETER SinPantalla
  No instala ni configura UltraVNC (la pestana Pantalla de Puente).

.PARAMETER SinHermes
  No toca Hermes.

.PARAMETER ConectarHermes
  Enciende el MCP de Puente y agrega a Hermes la configuracion para usarlo, de
  modo que Hermes pueda mandarle trabajo a los agentes de Claude Code.

.PARAMETER Simular
  Dice que haria cada paso, sin cambiar nada.

.EXAMPLE
  .\scripts\preparar-windows.ps1 -Simular
  .\scripts\preparar-windows.ps1
  .\scripts\preparar-windows.ps1 -ConectarHermes
#>
[CmdletBinding()]
param(
  [string]$Ruta = '',
  [int]$Puerto = 4517,
  [switch]$SinPantalla,
  [switch]$SinHermes,
  [switch]$ConectarHermes,
  [switch]$Simular
)

$ErrorActionPreference = 'Stop'
# Aqui y no en param(): con powershell -File, Windows PowerShell 5.1 todavia no
# ha llenado $PSScriptRoot cuando calcula los valores por defecto.
if (-not $Ruta) { $Ruta = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path) }
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

# ---- como se reporta cada paso ---------------------------------------------------

$script:Pendientes = New-Object System.Collections.Generic.List[string]

function Titulo([string]$Texto) {
  Write-Host ''
  Write-Host $Texto -ForegroundColor Cyan
}

function Bien([string]$Texto) { Write-Host "  [ok]      $Texto" -ForegroundColor Green }
function Hecho([string]$Texto) { Write-Host "  [cambio]  $Texto" -ForegroundColor Yellow }
function Nota([string]$Texto) { Write-Host "  [nota]    $Texto" -ForegroundColor Gray }

# Algo que el script no pudo o no debe resolver solo: se avisa y se repite al final.
function Falta([string]$Texto) {
  Write-Host "  [falta]   $Texto" -ForegroundColor Red
  $script:Pendientes.Add($Texto)
}

# Ejecuta un cambio, o solo lo anuncia cuando se corre con -Simular.
# Los nombres de sus parametros no deben repetirse en el resto del script: dentro
# del bloque, una variable de afuera con el mismo nombre quedaria tapada.
function Cambiar([string]$TextoCambio, [scriptblock]$BloqueCambio) {
  if ($Simular) {
    Write-Host "  [haria]   $TextoCambio" -ForegroundColor Yellow
    return
  }
  try {
    & $BloqueCambio | Out-Null
    Hecho $TextoCambio
  } catch {
    Falta "$TextoCambio. No se pudo: $($_.Exception.Message)"
  }
}

# Corre un programa y devuelve lo que escribio. En PowerShell 5.1, un programa
# que escribe en su salida de error haria fallar el script si no se aisla asi.
# El codigo de salida queda en $LASTEXITCODE.
function Salida([scriptblock]$Bloque) {
  $antes = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { return (& $Bloque 2>&1 | Out-String) } finally { $ErrorActionPreference = $antes }
}

# Corre un programa que podria quedarse esperando una respuesta: sin teclado que
# leer y con un limite de tiempo. Si falla o no termina, el error trae lo ultimo
# que escribio, que de otro modo nadie veria.
function Correr-Limitado([string]$Programa, [string[]]$Argumentos, [int]$Segundos = 120) {
  $base = Join-Path $env:TEMP ('puente-' + [guid]::NewGuid().ToString('N'))
  $entrada = "$base.in"; $salida = "$base.out"; $errores = "$base.err"
  Set-Content -LiteralPath $entrada -Value '' -Encoding ASCII
  try {
    $proceso = Start-Process -FilePath $Programa -ArgumentList $Argumentos -NoNewWindow -PassThru -RedirectStandardInput $entrada -RedirectStandardOutput $salida -RedirectStandardError $errores
    $null = $proceso.Handle
    $termino = $proceso.WaitForExit($Segundos * 1000)
    if (-not $termino) { Salida { taskkill /PID $proceso.Id /T /F } | Out-Null }
    $texto = ''
    foreach ($f in @($salida, $errores)) {
      if (Test-Path -LiteralPath $f) { $texto += (Get-Content -LiteralPath $f -Raw -ErrorAction SilentlyContinue) }
    }
    $final = (($texto -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 6) -join ' | ')
    $orden = "$(Split-Path -Leaf $Programa) $($Argumentos -join ' ')"
    if (-not $termino) { throw "$orden no termino en $Segundos segundos y se detuvo. Lo ultimo que dijo: $final" }
    if ($proceso.ExitCode -ne 0) { throw "$orden fallo (codigo $($proceso.ExitCode)). Lo ultimo que dijo: $final" }
  } finally {
    Remove-Item -LiteralPath $entrada, $salida, $errores -Force -ErrorAction SilentlyContinue
  }
}

function Buscar([string]$Nombre, [string[]]$Lugares) {
  foreach ($lugar in $Lugares) {
    if ($lugar -and (Test-Path -LiteralPath $lugar)) { return $lugar }
  }
  $cmd = Get-Command $Nombre -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return $null
}

function Escucha([int]$Port) {
  try {
    $cliente = New-Object System.Net.Sockets.TcpClient
    $espera = $cliente.BeginConnect('127.0.0.1', $Port, $null, $null)
    $ok = $espera.AsyncWaitHandle.WaitOne(800) -and $cliente.Connected
    $cliente.Close()
    return $ok
  } catch { return $false }
}

# Pone una clave dentro de una seccion de un archivo .ini, sin tocar lo demas.
function Poner-Ini([string]$Archivo, [string]$Seccion, [string]$Clave, [string]$Valor) {
  $lineas = New-Object System.Collections.Generic.List[string]
  if (Test-Path -LiteralPath $Archivo) { foreach ($l in (Get-Content -LiteralPath $Archivo)) { $lineas.Add($l) } }
  $inicio = -1
  for ($i = 0; $i -lt $lineas.Count; $i++) {
    if ($lineas[$i].Trim() -ieq "[$Seccion]") { $inicio = $i; break }
  }
  if ($inicio -lt 0) {
    $lineas.Add("[$Seccion]")
    $lineas.Add("$Clave=$Valor")
  } else {
    $puesto = $false
    $fin = $lineas.Count
    for ($i = $inicio + 1; $i -lt $lineas.Count; $i++) {
      if ($lineas[$i].Trim().StartsWith('[')) { $fin = $i; break }
      if ($lineas[$i] -match ('^\s*' + [regex]::Escape($Clave) + '\s*=')) {
        $lineas[$i] = "$Clave=$Valor"
        $puesto = $true
        break
      }
    }
    if (-not $puesto) { $lineas.Insert($fin, "$Clave=$Valor") }
  }
  Set-Content -LiteralPath $Archivo -Value $lineas -Encoding ASCII
}

function Texto-Azar([int]$Largo) {
  $letras = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  $bytes = New-Object byte[] $Largo
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $out = ''
  foreach ($b in $bytes) { $out += $letras[$b % $letras.Length] }
  return $out
}

# ---- antes de empezar ------------------------------------------------------------

$identidad = [Security.Principal.WindowsIdentity]::GetCurrent()
$esAdmin = (New-Object Security.Principal.WindowsPrincipal $identidad).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $esAdmin) {
  Write-Host 'Abre PowerShell como administrador y vuelve a correr este script.' -ForegroundColor Red
  exit 1
}

$Usuario = $identidad.Name
$Maquina = $env:COMPUTERNAME
$PuenteHome = Join-Path $env:USERPROFILE '.puente'

Write-Host "Preparando $Maquina para Puente, con el usuario $Usuario." -ForegroundColor White
if ($Simular) { Write-Host 'Modo simulacion: no se cambia nada.' -ForegroundColor Yellow }
Nota 'Si este no es el usuario que va a usar la PC, cierra y abre la consola con el correcto.'

# ---- 1. energia: que no se duerma ------------------------------------------------

Titulo '1. Energia'
Cambiar 'La PC no se suspende sola ni hiberna estando conectada' {
  powercfg /change standby-timeout-ac 0
  if ($LASTEXITCODE -ne 0) { throw 'powercfg no acepto el cambio' }
  powercfg /change hibernate-timeout-ac 0
}
Cambiar 'Al despertar no pide la contrasena' {
  powercfg /SETACVALUEINDEX SCHEME_CURRENT SUB_NONE CONSOLELOCK 0
  if ($LASTEXITCODE -ne 0) { throw 'powercfg no acepto el cambio' }
  powercfg /SETACTIVE SCHEME_CURRENT
}
Nota 'La pantalla si puede apagarse: eso no afecta a Puente ni a la pantalla remota.'

# ---- 2. sesion: abierta y sin bloquearse -----------------------------------------

Titulo '2. Sesion de Windows'
$escritorio = 'HKCU:\Control Panel\Desktop'
Cambiar 'Sin protector de pantalla ni bloqueo al volver de el' {
  Set-ItemProperty -Path $escritorio -Name ScreenSaveActive -Value '0'
  Set-ItemProperty -Path $escritorio -Name ScreenSaverIsSecure -Value '0'
}
$winlogonUsuario = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Winlogon'
Cambiar 'Sin bloqueo dinamico (el que bloquea cuando se aleja tu telefono)' {
  if (-not (Test-Path $winlogonUsuario)) { New-Item -Path $winlogonUsuario -Force | Out-Null }
  Set-ItemProperty -Path $winlogonUsuario -Name EnableGoodbye -Value 0 -Type DWord
}

$politica = Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' -ErrorAction SilentlyContinue
if ($politica -and $politica.InactivityTimeoutSecs -gt 0) {
  Falta "Una politica bloquea la sesion tras $($politica.InactivityTimeoutSecs) segundos sin uso (InactivityTimeoutSecs). Hay que quitarla para que la sesion quede abierta."
} else {
  Bien 'Ninguna politica bloquea la sesion por inactividad'
}

$winlogon = Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon' -ErrorAction SilentlyContinue
if ($winlogon -and "$($winlogon.AutoAdminLogon)" -eq '1') {
  Bien "Windows inicia sesion solo al encender, como $($winlogon.DefaultUserName)"
} else {
  Falta 'Windows no inicia sesion solo al encender. Tras un reinicio se queda en la pantalla de inicio y Puente no arranca. Se configura a mano con Autologon de Sysinternals (ver el README).'
}

$monitores = @(Get-CimInstance -Namespace root\wmi -ClassName WmiMonitorBasicDisplayParams -ErrorAction SilentlyContinue)
if ($monitores.Count -eq 0) {
  Falta 'No se detecta ningun monitor. Sin uno, Windows no dibuja el escritorio y la pantalla remota y el control de pantalla de los agentes ven negro. Hace falta un adaptador HDMI fantasma o una pantalla virtual (ver el README).'
} else {
  Bien "Hay $($monitores.Count) monitor(es) conectado(s)"
}

# ---- 3. Puente: que arranque al iniciar sesion ------------------------------------

Titulo '3. Puente'
$app = Buscar 'Puente.exe' @(
  (Join-Path $env:LOCALAPPDATA 'Programs\Puente\Puente.exe'),
  (Join-Path $env:ProgramFiles 'Puente\Puente.exe')
)
$node = Buscar 'node.exe' @((Join-Path $env:ProgramFiles 'nodejs\node.exe'))
$servidor = Join-Path $Ruta 'server\index.mjs'
$accion = $null

if ($app) {
  Bien "La app de escritorio esta instalada en $app"
  $accion = New-ScheduledTaskAction -Execute $app
} elseif ((Test-Path -LiteralPath $servidor) -and $node) {
  Nota "No esta la app de escritorio: Puente correra como servidor desde $Ruta"
  if (-not (Test-Path -LiteralPath (Join-Path $Ruta 'node_modules'))) {
    Cambiar 'Instalar las dependencias de Puente (npm install)' {
      Push-Location $Ruta
      try { npm install --no-audit --no-fund } finally { Pop-Location }
    }
  }
  if (-not (Test-Path -LiteralPath (Join-Path $Ruta 'dist\index.html'))) {
    Cambiar 'Compilar la interfaz de Puente (npm run build)' {
      Push-Location $Ruta
      try { npm run build } finally { Pop-Location }
    }
  }
  $orden = "Set-Location -LiteralPath '$Ruta'; `$env:PUENTE_PORT='$Puerto'; & '$node' server\index.mjs"
  $accion = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -Command `"$orden`""
} else {
  Falta "No encuentro Puente. Instala la app de escritorio, o instala Node.js 20 o mas nuevo y clona el repositorio en $Ruta."
}

if ($accion) {
  $tarea = Get-ScheduledTask -TaskName 'Puente' -ErrorAction SilentlyContinue
  if ($tarea) {
    Bien 'La tarea programada "Puente" ya existe'
  } else {
    Cambiar 'Crear la tarea programada "Puente", que lo abre al iniciar sesion' {
      $disparo = New-ScheduledTaskTrigger -AtLogOn -User $Usuario
      # Sin privilegios elevados: los agentes y la terminal corren como tu usuario normal.
      $quien = New-ScheduledTaskPrincipal -UserId $Usuario -LogonType Interactive -RunLevel Limited
      $ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
      Register-ScheduledTask -TaskName 'Puente' -Action $accion -Trigger $disparo -Principal $quien -Settings $ajustes -Description 'Abre Puente al iniciar sesion' | Out-Null
    }
  }
  if (Escucha $Puerto) {
    Bien "Puente responde en el puerto $Puerto"
  } else {
    Cambiar 'Abrir Puente ahora' {
      Start-ScheduledTask -TaskName 'Puente'
      Start-Sleep -Seconds 8
      if (-not (Escucha $Puerto)) { throw "sigue sin responder en el puerto $Puerto" }
    }
  }
}

# ---- 4. Tailscale: entrar desde el tailnet -----------------------------------------

Titulo '4. Tailscale'
$tailscale = Buscar 'tailscale.exe' @((Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'))
if (-not $tailscale) {
  Falta 'Tailscale no esta instalado. Instalalo desde https://tailscale.com/download e inicia sesion.'
} else {
  $estado = $null
  try { $estado = (Salida { & $tailscale status --json }) | ConvertFrom-Json } catch { }
  if (-not $estado -or $estado.BackendState -ne 'Running') {
    Falta 'Tailscale esta instalado pero no conectado. Abrelo e inicia sesion, y vuelve a correr el script.'
  } else {
    Bien "Tailscale esta conectado como $(($estado.Self.DNSName).TrimEnd('.'))"
    Cambiar 'Tailscale sigue conectado aunque nadie haya iniciado sesion (modo desatendido)' {
      & $tailscale set --unattended=true
      if ($LASTEXITCODE -ne 0) { throw 'tailscale set --unattended=true fallo' }
    }
    $serve = Salida { & $tailscale serve status }
    if ($serve -match "127\.0\.0\.1:$Puerto|localhost:$Puerto") {
      Bien 'Tailscale Serve ya publica a Puente dentro del tailnet'
    } else {
      Cambiar "Publicar a Puente dentro del tailnet con HTTPS (tailscale serve --bg $Puerto)" {
        & $tailscale serve --bg $Puerto
        if ($LASTEXITCODE -ne 0) { throw 'tailscale serve fallo; revisa que el tailnet tenga HTTPS activado' }
      }
    }
  }
}

# ---- 5. Claude Code: con sesion iniciada -------------------------------------------

Titulo '5. Claude Code'
$claude = Buscar 'claude' @((Join-Path $env:USERPROFILE '.local\bin\claude.exe'))
$credenciales = Join-Path $env:USERPROFILE '.claude\.credentials.json'
if ($claude) {
  Salida { & $claude auth status } | Out-Null
  if ($LASTEXITCODE -eq 0) {
    Bien 'Claude Code tiene la sesion iniciada'
  } else {
    Falta 'Claude Code esta instalado pero sin sesion. Corre: claude auth login'
  }
} elseif (Test-Path -LiteralPath $credenciales) {
  Bien 'Hay credenciales de Claude Code guardadas para este usuario'
  Nota 'El comando claude no esta en el PATH; Puente trae el suyo, asi que funciona igual.'
} else {
  Falta 'Claude Code no esta instalado ni tiene sesion. Instalalo con: winget install Anthropic.ClaudeCode   y luego corre: claude auth login'
}

# ---- Codex: con sesion iniciada (opcional) ------------------------------------------

Titulo '5b. Codex'
$codexPropio = Join-Path $Ruta 'node_modules\@openai\codex-win32-x64'
$codex = Buscar 'codex' @()
if ((Test-Path -LiteralPath (Join-Path $env:USERPROFILE '.codex\auth.json'))) {
  Bien 'Codex tiene la sesion iniciada: Puente puede lanzar agentes de Codex con tu plan de ChatGPT'
} elseif ($codex -or (Test-Path -LiteralPath $codexPropio)) {
  Nota 'Codex esta disponible pero sin sesion. Si quieres agentes de Codex, corre dentro de la carpeta de Puente: npx codex login'
} else {
  Nota 'Codex no esta instalado. Solo hace falta si quieres agentes de Codex ademas de los de Claude Code.'
}

# ---- 6. pantalla remota: UltraVNC como servicio, cerrado a la red -----------------

Titulo '6. Pantalla remota'
if ($SinPantalla) {
  Nota 'Omitido por -SinPantalla.'
} else {
  $carpetas = @(
    (Join-Path $env:ProgramFiles 'uvnc\UltraVNC'),
    (Join-Path $env:ProgramFiles 'uvnc bvba\UltraVNC'),
    (Join-Path $env:ProgramFiles 'UltraVNC')
  )
  $winvnc = Buscar 'winvnc.exe' ($carpetas | ForEach-Object { Join-Path $_ 'winvnc.exe' })
  if (-not $winvnc) {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
      Cambiar 'Instalar UltraVNC con winget' {
        winget install --id uvncbvba.UltraVNC -e --silent --accept-package-agreements --accept-source-agreements
        if ($LASTEXITCODE -ne 0) { throw "winget termino con codigo $LASTEXITCODE" }
      }
      $winvnc = Buscar 'winvnc.exe' ($carpetas | ForEach-Object { Join-Path $_ 'winvnc.exe' })
    } else {
      Falta 'No esta winget para instalar UltraVNC. Instalalo desde https://uvnc.com/downloads y vuelve a correr el script.'
    }
  }

  if ($winvnc) {
    Bien "UltraVNC esta en $winvnc"
    $carpetaVnc = Split-Path -Parent $winvnc
    $servicio = Get-Service -Name 'uvnc_service' -ErrorAction SilentlyContinue

    # Las versiones nuevas leen su configuracion de ProgramData; las viejas, de su propia carpeta.
    $iniNuevo = Join-Path $env:ProgramData 'UltraVNC\ultravnc.ini'
    $iniViejo = Join-Path $carpetaVnc 'ultravnc.ini'
    $inis = @($iniNuevo)
    if (Test-Path -LiteralPath $iniViejo) { $inis += $iniViejo }

    Cambiar 'UltraVNC solo acepta conexiones de la propia PC, con contrasena propia' {
      if ($servicio -and $servicio.Status -eq 'Running') { Stop-Service -Name 'uvnc_service' -Force }
      $dir = Split-Path -Parent $iniNuevo
      if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
      foreach ($ini in $inis) {
        Poner-Ini $ini 'admin' 'LoopbackOnly' '1'
        Poner-Ini $ini 'admin' 'AllowLoopback' '1'
        Poner-Ini $ini 'admin' 'AuthRequired' '1'
        Poner-Ini $ini 'admin' 'MSLogonRequired' '0'
        Poner-Ini $ini 'admin' 'NewMSLogon' '0'
      }
    }

    # La contrasena de VNC usa solo 8 caracteres. Puente la guarda para no pedirla en cada dispositivo.
    $pantalla = Join-Path $PuenteHome 'screen.json'
    $guardada = $null
    if (Test-Path -LiteralPath $pantalla) {
      try { $guardada = (Get-Content -LiteralPath $pantalla -Raw | ConvertFrom-Json).password } catch { }
    }
    if ($guardada) {
      Bien 'Puente ya tiene guardada la contrasena de la pantalla'
    } else {
      $setpasswd = Join-Path $carpetaVnc 'setpasswd.exe'
      if (Test-Path -LiteralPath $setpasswd) {
        Cambiar 'Poner una contrasena nueva a UltraVNC y guardarla en Puente' {
          $clave = Texto-Azar 8
          Push-Location $carpetaVnc
          try { & $setpasswd $clave } finally { Pop-Location }
          if (-not (Test-Path -LiteralPath $PuenteHome)) { New-Item -ItemType Directory -Path $PuenteHome -Force | Out-Null }
          Set-Content -LiteralPath $pantalla -Value (@{ password = $clave } | ConvertTo-Json) -Encoding ASCII
        }
      } else {
        Falta "No encuentro setpasswd.exe en $carpetaVnc. Pon la contrasena desde la configuracion de UltraVNC; Puente te la pedira la primera vez."
      }
    }

    if ($servicio) {
      Cambiar 'Reiniciar el servicio de UltraVNC con la configuracion nueva' { Restart-Service -Name 'uvnc_service' -Force }
    } else {
      Cambiar 'Registrar UltraVNC como servicio de Windows e iniciarlo' {
        & $winvnc -install
        Start-Sleep -Seconds 5
        $nuevo = Get-Service -Name 'uvnc_service' -ErrorAction SilentlyContinue
        if (-not $nuevo) { throw 'winvnc -install no dejo el servicio uvnc_service' }
        if ($nuevo.Status -ne 'Running') { Start-Service -Name 'uvnc_service' }
      }
    }

    # Aunque algo cambie la configuracion, el cortafuegos no deja entrar a nadie de fuera.
    if (Get-NetFirewallRule -DisplayName 'Puente: VNC solo local' -ErrorAction SilentlyContinue) {
      Bien 'El cortafuegos ya bloquea el puerto de VNC desde la red'
    } else {
      Cambiar 'Bloquear en el cortafuegos el puerto 5900 desde la red' {
        New-NetFirewallRule -DisplayName 'Puente: VNC solo local' -Direction Inbound -Protocol TCP -LocalPort 5900 -Action Block | Out-Null
      }
    }

    if (-not $Simular) {
      # El servicio tarda unos segundos en abrir su puerto.
      for ($i = 0; $i -lt 10 -and -not (Escucha 5900); $i++) { Start-Sleep -Seconds 2 }
      if (Escucha 5900) {
        Bien 'UltraVNC responde en el puerto 5900 de la propia PC'
        $abiertos = @(Get-NetTCPConnection -LocalPort 5900 -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -notin @('127.0.0.1', '::1') })
        if ($abiertos.Count -gt 0) {
          Falta "UltraVNC tambien escucha en $($abiertos[0].LocalAddress), no solo en la propia PC. El cortafuegos lo tapa, pero revisa que LoopbackOnly=1 haya quedado en su configuracion."
        }
      } else {
        $estado = (Get-Service -Name 'uvnc_service' -ErrorAction SilentlyContinue).Status
        if (-not $estado) { $estado = 'no existe' }
        Falta "UltraVNC no responde en el puerto 5900. El servicio uvnc_service esta: $estado."
      }
    }
  }
}

# ---- 7. Hermes: servidor API y control de pantalla ---------------------------------

Titulo '7. Hermes'
if ($SinHermes) {
  Nota 'Omitido por -SinHermes.'
} else {
  $hermesHome = if ($env:HERMES_HOME) { $env:HERMES_HOME } else { Join-Path $env:LOCALAPPDATA 'hermes' }
  $hermes = Buscar 'hermes.exe' @((Join-Path $hermesHome 'bin\hermes.exe'))
  if (-not $hermes) {
    Nota 'Hermes no esta instalado en esta PC; no hay nada que preparar.'
  } else {
    Bien "Hermes esta en $hermes"
    $envFile = Join-Path $hermesHome '.env'
    $envTexto = if (Test-Path -LiteralPath $envFile) { Get-Content -LiteralPath $envFile -Raw } else { '' }
    $reiniciar = $false

    if ($envTexto -match '(?m)^\s*API_SERVER_ENABLED\s*=\s*["'']?(true|1|yes|on)') {
      Bien 'El servidor API de Hermes ya esta activado'
    } else {
      Cambiar 'Activar el servidor API de Hermes (para chatear con el desde Puente)' {
        Add-Content -LiteralPath $envFile -Value "`r`nAPI_SERVER_ENABLED=true" -Encoding ASCII
      }
      $reiniciar = $true
    }
    if ($envTexto -match '(?m)^\s*API_SERVER_KEY\s*=\s*\S') {
      Bien 'El servidor API de Hermes ya tiene llave'
    } else {
      Cambiar 'Crear la llave del servidor API de Hermes' {
        Add-Content -LiteralPath $envFile -Value "API_SERVER_KEY=$(Texto-Azar 40)" -Encoding ASCII
      }
      $reiniciar = $true
    }

    Salida { schtasks /Query /TN Hermes_Gateway } | Out-Null
    if ($LASTEXITCODE -ne 0) {
      Cambiar 'Registrar el gateway de Hermes para que arranque al iniciar sesion' {
        Correr-Limitado $hermes @('gateway', 'install')
      }
      $reiniciar = $true
    } else {
      Bien 'El gateway de Hermes ya arranca al iniciar sesion'
    }
    if ($reiniciar) {
      Cambiar 'Reiniciar el gateway de Hermes para que tome los cambios' {
        Correr-Limitado $hermes @('gateway', 'restart')
        Start-Sleep -Seconds 6
      }
    }
    if (-not $Simular) {
      if (Escucha 8642) { Bien 'El servidor API de Hermes responde en el puerto 8642' }
      else { Falta 'El servidor API de Hermes no responde en el puerto 8642. Revisa: hermes gateway status' }
    }

    Cambiar 'Instalar el control de pantalla de Hermes (hermes computer-use install)' {
      Correr-Limitado $hermes @('computer-use', 'install') 300
    }
    Nota 'Para que Hermes lo use siempre, agrega computer_use a sus toolsets (hermes tools, o hermes config edit).'
    Nota 'Hermes no puede manejar ventanas de administrador a menos que el mismo corra como administrador.'

    if ($ConectarHermes) {
      $mcpFile = Join-Path $PuenteHome 'mcp.json'
      $mcp = $null
      if (Test-Path -LiteralPath $mcpFile) {
        try { $mcp = Get-Content -LiteralPath $mcpFile -Raw | ConvertFrom-Json } catch { }
      }
      $token = if ($mcp -and $mcp.token) { $mcp.token } else { Texto-Azar 32 }
      Cambiar 'Encender el MCP de Puente' {
        if (-not (Test-Path -LiteralPath $PuenteHome)) { New-Item -ItemType Directory -Path $PuenteHome -Force | Out-Null }
        Set-Content -LiteralPath $mcpFile -Value (@{ enabled = $true; token = $token } | ConvertTo-Json) -Encoding ASCII
      }
      $config = Join-Path $hermesHome 'config.yaml'
      $yaml = if (Test-Path -LiteralPath $config) { Get-Content -LiteralPath $config -Raw } else { '' }
      if ($yaml -match '(?m)^mcp_servers\s*:') {
        Falta "El config.yaml de Hermes ya tiene una seccion mcp_servers y no la toco. Agrega ahi el servidor puente con el fragmento que muestra Puente (boton del enchufe)."
      } else {
        Cambiar 'Agregar a Hermes la conexion al MCP de Puente' {
          $bloque = "`r`nmcp_servers:`r`n  puente:`r`n    url: `"http://127.0.0.1:$Puerto/mcp`"`r`n    headers:`r`n      Authorization: `"Bearer $token`"`r`n"
          Add-Content -LiteralPath $config -Value $bloque -Encoding ASCII
          Correr-Limitado $hermes @('gateway', 'restart')
        }
      }
    }
  }
}

# ---- resumen ----------------------------------------------------------------------

Titulo 'Resumen'
if ($script:Pendientes.Count -eq 0) {
  Write-Host '  Todo listo.' -ForegroundColor Green
} else {
  Write-Host "  Quedan $($script:Pendientes.Count) cosa(s) por resolver a mano:" -ForegroundColor Yellow
  foreach ($p in $script:Pendientes) { Write-Host "   - $p" -ForegroundColor Yellow }
}
if ($Simular) { Write-Host '  Fue una simulacion: corre el script sin -Simular para aplicar los cambios.' -ForegroundColor Yellow }
