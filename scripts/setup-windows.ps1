<#
.SYNOPSIS
  Gets a Windows PC ready to be the Puente host: always on, with the session
  signed in, and with Puente, Tailscale, the remote screen and Hermes running.

.DESCRIPTION
  Each step first checks the state of the machine and only changes what is
  missing, so it can be run as many times as needed. With -DryRun it changes
  nothing: it only says what it would do.

  Run it in a PowerShell console opened as administrator, as the same user that
  is going to use the PC.

  What it does NOT do, because it needs your password or your decision:
    - Sign in to Windows automatically at power-on (see the README).
    - Sign in to Claude Code and Tailscale.
    - Install a virtual display if the PC has no monitor.

.NOTES
  The text is ASCII-only on purpose: Windows PowerShell 5.1 misreads UTF-8 files
  that have no byte order mark, and one misread character can break the whole
  script.

.PARAMETER Path
  Folder of the Puente repository. Defaults to the folder that contains
  scripts\.

.PARAMETER Port
  Puente port. Defaults to 4517.

.PARAMETER NoScreen
  Does not install or configure UltraVNC (the Screen tab in Puente).

.PARAMETER NoHermes
  Does not touch Hermes.

.PARAMETER ConnectHermes
  Turns on the Puente MCP and adds to Hermes the configuration to use it, so
  that Hermes can hand work to the Claude Code agents.

.PARAMETER DryRun
  Says what each step would do, without changing anything.

.EXAMPLE
  .\scripts\setup-windows.ps1 -DryRun
  .\scripts\setup-windows.ps1
  .\scripts\setup-windows.ps1 -ConnectHermes
#>
[CmdletBinding()]
param(
  # The aliases are the parameter names from when this script was in Spanish;
  # they keep existing commands working.
  [Alias('Ruta')][string]$Path = '',
  [Alias('Puerto')][int]$Port = 4517,
  [Alias('SinPantalla')][switch]$NoScreen,
  [Alias('SinHermes')][switch]$NoHermes,
  [Alias('ConectarHermes')][switch]$ConnectHermes,
  [Alias('Simular')][switch]$DryRun
)

$ErrorActionPreference = 'Stop'
# Here and not in param(): with powershell -File, Windows PowerShell 5.1 has not
# yet filled in $PSScriptRoot when it computes the default values.
if (-not $Path) { $Path = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path) }
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

# ---- how each step is reported ---------------------------------------------------

$script:Pending = New-Object System.Collections.Generic.List[string]

function Write-Section([string]$Text) {
  Write-Host ''
  Write-Host $Text -ForegroundColor Cyan
}

function Write-Ok([string]$Text) { Write-Host "  [ok]      $Text" -ForegroundColor Green }
function Write-Changed([string]$Text) { Write-Host "  [changed] $Text" -ForegroundColor Yellow }
function Write-Note([string]$Text) { Write-Host "  [note]    $Text" -ForegroundColor Gray }

# Something the script could not or should not sort out by itself: it is flagged and repeated at the end.
function Write-Todo([string]$Text) {
  Write-Host "  [todo]    $Text" -ForegroundColor Red
  $script:Pending.Add($Text)
}

# Runs a change, or only announces it when run with -DryRun.
# Its parameter names must not be reused anywhere else in the script: inside the
# block, an outer variable with the same name would be hidden.
function Invoke-Change([string]$ChangeText, [scriptblock]$ChangeBlock) {
  if ($DryRun) {
    Write-Host "  [would]   $ChangeText" -ForegroundColor Yellow
    return
  }
  try {
    & $ChangeBlock | Out-Null
    Write-Changed $ChangeText
  } catch {
    Write-Todo "$ChangeText. Failed: $($_.Exception.Message)"
  }
}

# Runs a program and returns what it wrote. In PowerShell 5.1, a program that
# writes to its error output would make the script fail unless it is isolated
# like this. The exit code is left in $LASTEXITCODE.
function Get-Output([scriptblock]$Block) {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { return (& $Block 2>&1 | Out-String) } finally { $ErrorActionPreference = $previous }
}

# Runs a program that might sit waiting for an answer: with no keyboard to read
# from and with a time limit. If it fails or does not finish, the error carries
# the last thing it wrote, which nobody would see otherwise.
function Invoke-Limited([string]$Program, [string[]]$Arguments, [int]$Seconds = 120) {
  $base = Join-Path $env:TEMP ('puente-' + [guid]::NewGuid().ToString('N'))
  $inFile = "$base.in"; $outFile = "$base.out"; $errFile = "$base.err"
  Set-Content -LiteralPath $inFile -Value '' -Encoding ASCII
  try {
    $process = Start-Process -FilePath $Program -ArgumentList $Arguments -NoNewWindow -PassThru -RedirectStandardInput $inFile -RedirectStandardOutput $outFile -RedirectStandardError $errFile
    $null = $process.Handle
    $finished = $process.WaitForExit($Seconds * 1000)
    if (-not $finished) { Get-Output { taskkill /PID $process.Id /T /F } | Out-Null }
    $text = ''
    foreach ($f in @($outFile, $errFile)) {
      if (Test-Path -LiteralPath $f) { $text += (Get-Content -LiteralPath $f -Raw -ErrorAction SilentlyContinue) }
    }
    $tail = (($text -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 6) -join ' | ')
    $command = "$(Split-Path -Leaf $Program) $($Arguments -join ' ')"
    if (-not $finished) { throw "$command did not finish within $Seconds seconds and was stopped. Last output: $tail" }
    if ($process.ExitCode -ne 0) { throw "$command failed (exit code $($process.ExitCode)). Last output: $tail" }
  } finally {
    Remove-Item -LiteralPath $inFile, $outFile, $errFile -Force -ErrorAction SilentlyContinue
  }
}

function Find-Program([string]$Name, [string[]]$Places) {
  foreach ($place in $Places) {
    if ($place -and (Test-Path -LiteralPath $place)) { return $place }
  }
  $cmd = Get-Command $Name -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return $null
}

function Test-Port([int]$Port) {
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $wait = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
    $ok = $wait.AsyncWaitHandle.WaitOne(800) -and $client.Connected
    $client.Close()
    return $ok
  } catch { return $false }
}

# Sets a key inside a section of an .ini file, leaving everything else untouched.
function Set-IniValue([string]$File, [string]$Section, [string]$Key, [string]$Value) {
  $lines = New-Object System.Collections.Generic.List[string]
  if (Test-Path -LiteralPath $File) { foreach ($l in (Get-Content -LiteralPath $File)) { $lines.Add($l) } }
  $start = -1
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i].Trim() -ieq "[$Section]") { $start = $i; break }
  }
  if ($start -lt 0) {
    $lines.Add("[$Section]")
    $lines.Add("$Key=$Value")
  } else {
    $done = $false
    $end = $lines.Count
    for ($i = $start + 1; $i -lt $lines.Count; $i++) {
      if ($lines[$i].Trim().StartsWith('[')) { $end = $i; break }
      if ($lines[$i] -match ('^\s*' + [regex]::Escape($Key) + '\s*=')) {
        $lines[$i] = "$Key=$Value"
        $done = $true
        break
      }
    }
    if (-not $done) { $lines.Insert($end, "$Key=$Value") }
  }
  Set-Content -LiteralPath $File -Value $lines -Encoding ASCII
}

function New-RandomText([int]$Length) {
  $alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  $bytes = New-Object byte[] $Length
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $out = ''
  foreach ($b in $bytes) { $out += $alphabet[$b % $alphabet.Length] }
  return $out
}

# ---- before starting -------------------------------------------------------------

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$isAdmin = (New-Object Security.Principal.WindowsPrincipal $identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Write-Host 'Open PowerShell as administrator and run this script again.' -ForegroundColor Red
  exit 1
}

$User = $identity.Name
$Machine = $env:COMPUTERNAME
$PuenteHome = Join-Path $env:USERPROFILE '.puente'

Write-Host "Setting up $Machine for Puente, as user $User." -ForegroundColor White
if ($DryRun) { Write-Host 'Dry run: nothing will be changed.' -ForegroundColor Yellow }
Write-Note 'If this is not the user that will use the PC, close this console and open it as the right one.'

# ---- 1. power: never go to sleep -------------------------------------------------

Write-Section '1. Power'
Invoke-Change 'The PC does not sleep or hibernate on its own while plugged in' {
  powercfg /change standby-timeout-ac 0
  if ($LASTEXITCODE -ne 0) { throw 'powercfg rejected the change' }
  powercfg /change hibernate-timeout-ac 0
}
Invoke-Change 'Waking up does not ask for the password' {
  powercfg /SETACVALUEINDEX SCHEME_CURRENT SUB_NONE CONSOLELOCK 0
  if ($LASTEXITCODE -ne 0) { throw 'powercfg rejected the change' }
  powercfg /SETACTIVE SCHEME_CURRENT
}
Write-Note 'The display may still turn off: that does not affect Puente or the remote screen.'

# ---- 2. session: signed in and never locked --------------------------------------

Write-Section '2. Windows session'
$desktop = 'HKCU:\Control Panel\Desktop'
Invoke-Change 'No screen saver, and no lock when coming back from it' {
  Set-ItemProperty -Path $desktop -Name ScreenSaveActive -Value '0'
  Set-ItemProperty -Path $desktop -Name ScreenSaverIsSecure -Value '0'
}
$userWinlogon = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Winlogon'
Invoke-Change 'No dynamic lock (the one that locks when your phone moves away)' {
  if (-not (Test-Path $userWinlogon)) { New-Item -Path $userWinlogon -Force | Out-Null }
  Set-ItemProperty -Path $userWinlogon -Name EnableGoodbye -Value 0 -Type DWord
}

$policy = Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' -ErrorAction SilentlyContinue
if ($policy -and $policy.InactivityTimeoutSecs -gt 0) {
  Write-Todo "A policy locks the session after $($policy.InactivityTimeoutSecs) seconds of inactivity (InactivityTimeoutSecs). It has to be removed for the session to stay open."
} else {
  Write-Ok 'No policy locks the session after inactivity'
}

$winlogon = Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon' -ErrorAction SilentlyContinue
if ($winlogon -and "$($winlogon.AutoAdminLogon)" -eq '1') {
  Write-Ok "Windows signs in automatically at power-on, as $($winlogon.DefaultUserName)"
} else {
  Write-Todo 'Windows does not sign in automatically at power-on. After a restart it stays on the sign-in screen and Puente does not start. Set it up by hand with Autologon from Sysinternals (see the README).'
}

$monitors = @(Get-CimInstance -Namespace root\wmi -ClassName WmiMonitorBasicDisplayParams -ErrorAction SilentlyContinue)
if ($monitors.Count -eq 0) {
  Write-Todo 'No monitor was detected. Without one, Windows does not draw the desktop, so the remote screen and the screen control used by the agents get only a black image. A dummy HDMI plug or a virtual display is needed (see the README).'
} else {
  Write-Ok "There are $($monitors.Count) monitor(s) connected"
}

# ---- 3. Puente: start at sign-in --------------------------------------------------

Write-Section '3. Puente'
$app = Find-Program 'Puente.exe' @(
  (Join-Path $env:LOCALAPPDATA 'Programs\Puente\Puente.exe'),
  (Join-Path $env:ProgramFiles 'Puente\Puente.exe')
)
$node = Find-Program 'node.exe' @((Join-Path $env:ProgramFiles 'nodejs\node.exe'))
$server = Join-Path $Path 'server\index.mjs'
$action = $null

if ($app) {
  Write-Ok "The desktop app is installed at $app"
  $action = New-ScheduledTaskAction -Execute $app
} elseif ((Test-Path -LiteralPath $server) -and $node) {
  Write-Note "The desktop app is not installed: Puente will run as a server from $Path"
  if (-not (Test-Path -LiteralPath (Join-Path $Path 'node_modules'))) {
    Invoke-Change 'Install the Puente dependencies (npm install)' {
      Push-Location $Path
      try { npm install --no-audit --no-fund } finally { Pop-Location }
    }
  }
  if (-not (Test-Path -LiteralPath (Join-Path $Path 'dist\index.html'))) {
    Invoke-Change 'Build the Puente interface (npm run build)' {
      Push-Location $Path
      try { npm run build } finally { Pop-Location }
    }
  }
  $command = "Set-Location -LiteralPath '$Path'; `$env:PUENTE_PORT='$Port'; & '$node' server\index.mjs"
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -Command `"$command`""
} else {
  Write-Todo "Puente was not found. Install the desktop app, or install Node.js 20 or newer and clone the repository into $Path."
}

if ($action) {
  $task = Get-ScheduledTask -TaskName 'Puente' -ErrorAction SilentlyContinue
  if ($task) {
    Write-Ok 'The scheduled task "Puente" already exists'
  } else {
    Invoke-Change 'Create the scheduled task "Puente", which opens it at sign-in' {
      $trigger = New-ScheduledTaskTrigger -AtLogOn -User $User
      # No elevated privileges: the agents and the terminal run as your normal user.
      $principal = New-ScheduledTaskPrincipal -UserId $User -LogonType Interactive -RunLevel Limited
      $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
      Register-ScheduledTask -TaskName 'Puente' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Opens Puente at sign-in' | Out-Null
    }
  }
  if (Test-Port $Port) {
    Write-Ok "Puente answers on port $Port"
  } else {
    Invoke-Change 'Open Puente now' {
      Start-ScheduledTask -TaskName 'Puente'
      Start-Sleep -Seconds 8
      if (-not (Test-Port $Port)) { throw "it still does not answer on port $Port" }
    }
  }
}

# ---- 4. Tailscale: reachable from the tailnet --------------------------------------

Write-Section '4. Tailscale'
$tailscale = Find-Program 'tailscale.exe' @((Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'))
if (-not $tailscale) {
  Write-Todo 'Tailscale is not installed. Install it from https://tailscale.com/download and sign in.'
} else {
  $state = $null
  try { $state = (Get-Output { & $tailscale status --json }) | ConvertFrom-Json } catch { }
  if (-not $state -or $state.BackendState -ne 'Running') {
    Write-Todo 'Tailscale is installed but not connected. Open it and sign in, then run the script again.'
  } else {
    Write-Ok "Tailscale is connected as $(($state.Self.DNSName).TrimEnd('.'))"
    Invoke-Change 'Tailscale stays connected even when nobody is signed in (unattended mode)' {
      & $tailscale set --unattended=true
      if ($LASTEXITCODE -ne 0) { throw 'tailscale set --unattended=true failed' }
    }
    $serve = Get-Output { & $tailscale serve status }
    if ($serve -match "127\.0\.0\.1:$Port|localhost:$Port") {
      Write-Ok 'Tailscale Serve already publishes Puente inside the tailnet'
    } else {
      Invoke-Change "Publish Puente inside the tailnet over HTTPS (tailscale serve --bg $Port)" {
        & $tailscale serve --bg $Port
        if ($LASTEXITCODE -ne 0) { throw 'tailscale serve failed; check that HTTPS is enabled for the tailnet' }
      }
    }
  }
}

# ---- 5. Claude Code: signed in ------------------------------------------------------

Write-Section '5. Claude Code'
$claude = Find-Program 'claude' @((Join-Path $env:USERPROFILE '.local\bin\claude.exe'))
$credentials = Join-Path $env:USERPROFILE '.claude\.credentials.json'
if ($claude) {
  Get-Output { & $claude auth status } | Out-Null
  if ($LASTEXITCODE -eq 0) {
    Write-Ok 'Claude Code is signed in'
  } else {
    Write-Todo 'Claude Code is installed but not signed in. Run: claude auth login'
  }
} elseif (Test-Path -LiteralPath $credentials) {
  Write-Ok 'There are saved Claude Code credentials for this user'
  Write-Note 'The claude command is not on the PATH; Puente ships its own, so it works anyway.'
} else {
  Write-Todo 'Claude Code is not installed and not signed in. Install it with: winget install Anthropic.ClaudeCode   and then run: claude auth login'
}

# ---- Codex: signed in (optional) -----------------------------------------------------

Write-Section '5b. Codex'
$bundledCodex = Join-Path $Path 'node_modules\@openai\codex-win32-x64'
$codex = Find-Program 'codex' @()
if ((Test-Path -LiteralPath (Join-Path $env:USERPROFILE '.codex\auth.json'))) {
  Write-Ok 'Codex is signed in: Puente can launch Codex agents on your ChatGPT plan'
} elseif ($codex -or (Test-Path -LiteralPath $bundledCodex)) {
  Write-Note 'Codex is available but not signed in. If you want Codex agents, run this inside the Puente folder: npx codex login'
} else {
  Write-Note 'Codex is not installed. It is only needed if you want Codex agents in addition to the Claude Code ones.'
}

# ---- 6. remote screen: UltraVNC as a service, closed to the network ---------------

Write-Section '6. Remote screen'
if ($NoScreen) {
  Write-Note 'Skipped because of -NoScreen.'
} else {
  $folders = @(
    (Join-Path $env:ProgramFiles 'uvnc\UltraVNC'),
    (Join-Path $env:ProgramFiles 'uvnc bvba\UltraVNC'),
    (Join-Path $env:ProgramFiles 'UltraVNC')
  )
  $winvnc = Find-Program 'winvnc.exe' ($folders | ForEach-Object { Join-Path $_ 'winvnc.exe' })
  if (-not $winvnc) {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
      Invoke-Change 'Install UltraVNC with winget' {
        winget install --id uvncbvba.UltraVNC -e --silent --accept-package-agreements --accept-source-agreements
        if ($LASTEXITCODE -ne 0) { throw "winget exited with code $LASTEXITCODE" }
      }
      $winvnc = Find-Program 'winvnc.exe' ($folders | ForEach-Object { Join-Path $_ 'winvnc.exe' })
    } else {
      Write-Todo 'winget is not available to install UltraVNC. Install UltraVNC from https://uvnc.com/downloads and run the script again.'
    }
  }

  if ($winvnc) {
    Write-Ok "UltraVNC is at $winvnc"
    $vncFolder = Split-Path -Parent $winvnc
    $service = Get-Service -Name 'uvnc_service' -ErrorAction SilentlyContinue

    # Newer versions read their configuration from ProgramData; older ones, from their own folder.
    $newIni = Join-Path $env:ProgramData 'UltraVNC\ultravnc.ini'
    $oldIni = Join-Path $vncFolder 'ultravnc.ini'
    $inis = @($newIni)
    if (Test-Path -LiteralPath $oldIni) { $inis += $oldIni }

    Invoke-Change 'UltraVNC only accepts connections from this PC, with its own password' {
      if ($service -and $service.Status -eq 'Running') { Stop-Service -Name 'uvnc_service' -Force }
      $dir = Split-Path -Parent $newIni
      if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
      foreach ($ini in $inis) {
        Set-IniValue $ini 'admin' 'LoopbackOnly' '1'
        Set-IniValue $ini 'admin' 'AllowLoopback' '1'
        Set-IniValue $ini 'admin' 'AuthRequired' '1'
        Set-IniValue $ini 'admin' 'MSLogonRequired' '0'
        Set-IniValue $ini 'admin' 'NewMSLogon' '0'
      }
    }

    # The VNC password uses only 8 characters. Puente saves it so it does not have to ask for it on every device.
    $screenFile = Join-Path $PuenteHome 'screen.json'
    $saved = $null
    if (Test-Path -LiteralPath $screenFile) {
      try { $saved = (Get-Content -LiteralPath $screenFile -Raw | ConvertFrom-Json).password } catch { }
    }
    if ($saved) {
      Write-Ok 'Puente already has the screen password saved'
    } else {
      $setpasswd = Join-Path $vncFolder 'setpasswd.exe'
      if (Test-Path -LiteralPath $setpasswd) {
        Invoke-Change 'Set a new UltraVNC password and save it in Puente' {
          $password = New-RandomText 8
          Push-Location $vncFolder
          try { & $setpasswd $password } finally { Pop-Location }
          if (-not (Test-Path -LiteralPath $PuenteHome)) { New-Item -ItemType Directory -Path $PuenteHome -Force | Out-Null }
          Set-Content -LiteralPath $screenFile -Value (@{ password = $password } | ConvertTo-Json) -Encoding ASCII
        }
      } else {
        Write-Todo "setpasswd.exe was not found in $vncFolder. Set the password from the UltraVNC settings; Puente will ask you for it the first time."
      }
    }

    if ($service) {
      Invoke-Change 'Restart the UltraVNC service with the new configuration' { Restart-Service -Name 'uvnc_service' -Force }
    } else {
      Invoke-Change 'Register UltraVNC as a Windows service and start it' {
        & $winvnc -install
        Start-Sleep -Seconds 5
        $created = Get-Service -Name 'uvnc_service' -ErrorAction SilentlyContinue
        if (-not $created) { throw 'winvnc -install did not create the uvnc_service service' }
        if ($created.Status -ne 'Running') { Start-Service -Name 'uvnc_service' }
      }
    }

    # Even if something changes the configuration, the firewall lets nobody in from outside.
    # The rule keeps its Spanish name ("VNC local only"): it is how the rule is found again,
    # and PCs set up before this script was translated already have it under that name.
    if (Get-NetFirewallRule -DisplayName 'Puente: VNC solo local' -ErrorAction SilentlyContinue) {
      Write-Ok 'The firewall already blocks the VNC port from the network'
    } else {
      Invoke-Change 'Block port 5900 from the network in the firewall' {
        New-NetFirewallRule -DisplayName 'Puente: VNC solo local' -Direction Inbound -Protocol TCP -LocalPort 5900 -Action Block | Out-Null
      }
    }

    if (-not $DryRun) {
      # The service takes a few seconds to open its port.
      for ($i = 0; $i -lt 10 -and -not (Test-Port 5900); $i++) { Start-Sleep -Seconds 2 }
      if (Test-Port 5900) {
        Write-Ok 'UltraVNC answers on port 5900 of this PC'
        $exposed = @(Get-NetTCPConnection -LocalPort 5900 -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -notin @('127.0.0.1', '::1') })
        if ($exposed.Count -gt 0) {
          Write-Todo "UltraVNC is also listening on $($exposed[0].LocalAddress), not only on this PC. The firewall covers it, but check that LoopbackOnly=1 is still in its configuration."
        }
      } else {
        $state = (Get-Service -Name 'uvnc_service' -ErrorAction SilentlyContinue).Status
        if (-not $state) { $state = 'missing' }
        Write-Todo "UltraVNC does not answer on port 5900. The uvnc_service service is: $state."
      }
    }
  }
}

# ---- 7. Hermes: API server and screen control --------------------------------------

Write-Section '7. Hermes'
if ($NoHermes) {
  Write-Note 'Skipped because of -NoHermes.'
} else {
  $hermesHome = if ($env:HERMES_HOME) { $env:HERMES_HOME } else { Join-Path $env:LOCALAPPDATA 'hermes' }
  $hermes = Find-Program 'hermes.exe' @((Join-Path $hermesHome 'bin\hermes.exe'))
  if (-not $hermes) {
    Write-Note 'Hermes is not installed on this PC; there is nothing to set up.'
  } else {
    Write-Ok "Hermes is at $hermes"
    $envFile = Join-Path $hermesHome '.env'
    $envText = if (Test-Path -LiteralPath $envFile) { Get-Content -LiteralPath $envFile -Raw } else { '' }
    $restart = $false

    if ($envText -match '(?m)^\s*API_SERVER_ENABLED\s*=\s*["'']?(true|1|yes|on)') {
      Write-Ok 'The Hermes API server is already enabled'
    } else {
      Invoke-Change 'Enable the Hermes API server (to chat with it from Puente)' {
        Add-Content -LiteralPath $envFile -Value "`r`nAPI_SERVER_ENABLED=true" -Encoding ASCII
      }
      $restart = $true
    }
    if ($envText -match '(?m)^\s*API_SERVER_KEY\s*=\s*\S') {
      Write-Ok 'The Hermes API server already has a key'
    } else {
      Invoke-Change 'Create the key for the Hermes API server' {
        Add-Content -LiteralPath $envFile -Value "API_SERVER_KEY=$(New-RandomText 40)" -Encoding ASCII
      }
      $restart = $true
    }

    Get-Output { schtasks /Query /TN Hermes_Gateway } | Out-Null
    if ($LASTEXITCODE -ne 0) {
      Invoke-Change 'Register the Hermes gateway so it starts at sign-in' {
        Invoke-Limited $hermes @('gateway', 'install')
      }
      $restart = $true
    } else {
      Write-Ok 'The Hermes gateway already starts at sign-in'
    }
    if ($restart) {
      Invoke-Change 'Restart the Hermes gateway so it picks up the changes' {
        Invoke-Limited $hermes @('gateway', 'restart')
        Start-Sleep -Seconds 6
      }
    }
    if (-not $DryRun) {
      if (Test-Port 8642) { Write-Ok 'The Hermes API server answers on port 8642' }
      else { Write-Todo 'The Hermes API server does not answer on port 8642. Check: hermes gateway status' }
    }

    Invoke-Change 'Install the Hermes screen control (hermes computer-use install)' {
      Invoke-Limited $hermes @('computer-use', 'install') 300
    }
    Write-Note 'For Hermes to always use it, add computer_use to its toolsets (hermes tools, or hermes config edit).'
    Write-Note 'Hermes cannot control administrator windows unless it runs as administrator itself.'

    if ($ConnectHermes) {
      $mcpFile = Join-Path $PuenteHome 'mcp.json'
      $mcp = $null
      if (Test-Path -LiteralPath $mcpFile) {
        try { $mcp = Get-Content -LiteralPath $mcpFile -Raw | ConvertFrom-Json } catch { }
      }
      $token = if ($mcp -and $mcp.token) { $mcp.token } else { New-RandomText 32 }
      Invoke-Change 'Turn on the Puente MCP' {
        if (-not (Test-Path -LiteralPath $PuenteHome)) { New-Item -ItemType Directory -Path $PuenteHome -Force | Out-Null }
        Set-Content -LiteralPath $mcpFile -Value (@{ enabled = $true; token = $token } | ConvertTo-Json) -Encoding ASCII
      }
      $config = Join-Path $hermesHome 'config.yaml'
      $yaml = if (Test-Path -LiteralPath $config) { Get-Content -LiteralPath $config -Raw } else { '' }
      if ($yaml -match '(?m)^mcp_servers\s*:') {
        Write-Todo "The Hermes config.yaml already has an mcp_servers section, and it was left untouched. Add the puente server there with the snippet that Puente shows (the plug button)."
      } else {
        Invoke-Change 'Add the connection to the Puente MCP to Hermes' {
          $entry = "`r`nmcp_servers:`r`n  puente:`r`n    url: `"http://127.0.0.1:$Port/mcp`"`r`n    headers:`r`n      Authorization: `"Bearer $token`"`r`n"
          Add-Content -LiteralPath $config -Value $entry -Encoding ASCII
          Invoke-Limited $hermes @('gateway', 'restart')
        }
      }
    }
  }
}

# ---- summary ---------------------------------------------------------------------

Write-Section 'Summary'
if ($script:Pending.Count -eq 0) {
  Write-Host '  All set.' -ForegroundColor Green
} else {
  Write-Host "  There are $($script:Pending.Count) thing(s) left to sort out by hand:" -ForegroundColor Yellow
  foreach ($p in $script:Pending) { Write-Host "   - $p" -ForegroundColor Yellow }
}
if ($DryRun) { Write-Host '  This was a dry run: run the script without -DryRun to apply the changes.' -ForegroundColor Yellow }
