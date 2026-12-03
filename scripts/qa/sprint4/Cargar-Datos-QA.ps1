param([string]$ProyectoRuta, [switch]$CrearUsuariosQa)
$ErrorActionPreference = 'Stop'
$scriptQa = Join-Path $PSScriptRoot 'seed-qa.cjs'
if (-not (Test-Path -LiteralPath $scriptQa)) { throw 'Falta seed-qa.cjs. Extrae todo el ZIP en una carpeta.' }
if (-not $ProyectoRuta) {
  $raizDesdeScriptQa = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
  if (Test-Path (Join-Path $raizDesdeScriptQa 'docker-compose.sprint3-local.yml')) {
    $ProyectoRuta = $raizDesdeScriptQa
  } elseif (Test-Path (Join-Path (Get-Location).Path 'docker-compose.sprint3-local.yml')) {
    $ProyectoRuta = (Get-Location).Path
  } else {
    throw 'Indica -ProyectoRuta con la carpeta local de taller_sis.'
  }
}
Set-Location -LiteralPath $ProyectoRuta
if (-not (Test-Path 'docker-compose.sprint3-local.yml')) { throw 'No se encontro la configuracion local de taller_sis.' }
$composeQa = @('-f','docker-compose.yml','-f','docker-compose.sprint3-local.yml','--profile','full')
$contenidoQa = Get-Content -LiteralPath $scriptQa -Raw -Encoding UTF8
function Ejecutar-CargaQa {
  param([string]$Servicio, [string[]]$Opciones)
  $salidaQa = @($contenidoQa | docker compose @composeQa exec -T $Servicio node - @Opciones)
  if ($LASTEXITCODE -ne 0) { throw "Fallo la carga de $Servicio. Revisa QA_ERROR arriba. Puedes repetir el script tras corregirlo." }
  $resultadoQa = @($salidaQa | Where-Object { $_ -like 'QA_RESULT=*' })
  if ($resultadoQa.Count -ne 1) { throw "No se recibio el resultado de $Servicio." }
  return ($resultadoQa[0].Substring(10) | ConvertFrom-Json)
}
$codificacionQaAnterior = $OutputEncoding
$codificacionConsolaQaAnterior = [Console]::OutputEncoding
try {
  $OutputEncoding = New-Object System.Text.UTF8Encoding($false)
  [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
  Write-Host 'Comprobando cuentas locales existentes...'
  $opcionesAuthQa = @('--local-qa','--area=auth')
  if ($CrearUsuariosQa) { $opcionesAuthQa += '--crear-usuarios' }
  $actoresQa = Ejecutar-CargaQa 'auth-service' $opcionesAuthQa
  foreach ($cuentaQa in @($actoresQa.cuentas)) {
    if (-not $cuentaQa) { continue }
    if ($cuentaQa.creada) {
      Write-Host "Cuenta QA creada: $($cuentaQa.correo) | Rol: $($cuentaQa.rol)"
      Write-Host "Contrasena generada: $($cuentaQa.password)"
    } else {
      Write-Host "Cuenta QA existente: $($cuentaQa.correo). Conserva su contrasena actual."
    }
  }
  Write-Host 'Cargando Produccion (sin borrar registros previos)...'
  $produccionQa = Ejecutar-CargaQa 'produccion-service' @('--local-qa','--area=produccion',"--actor=$($actoresQa.produccion)")
  $jsonQa = $produccionQa | ConvertTo-Json -Depth 12 -Compress
  $manifestQa = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($jsonQa))
  Write-Host 'Cargando Logistica y recursos locales de prueba...'
  $logisticaQa = Ejecutar-CargaQa 'logistica-service' @('--local-qa','--area=logistica',"--actor=$($actoresQa.logistica)","--manifest=$manifestQa")
  $reporteQa = [ordered]@{
    generadoEn = (Get-Date).ToString('o')
    periodoParaComprobar = [ordered]@{ desde=$produccionQa.anchor; hasta=$produccionQa.until }
    produccion = $produccionQa
    logistica = $logisticaQa
    valoresDelEscenario = [ordered]@{
      cumplimientoFechaPct=50; tiempoCicloHoras=3; fpyPct=85; mermaPct=10
      entregasATiempoPct=75; tiempoAtencionHoras=12; incidenciasPor100=75; usoCapacidadPct=60
    }
  }
  $reporteQa | ConvertTo-Json -Depth 15 | Set-Content -LiteralPath (Join-Path $PSScriptRoot 'Resultado-QA.json') -Encoding UTF8
  Write-Host ''
  Write-Host 'DATOS QA LISTOS. Recarga la pagina con Ctrl+F5.' -ForegroundColor Green
  Write-Host "Para comprobar cifras: periodo personalizado $($produccionQa.anchor) a $($produccionQa.until)."
  Write-Host 'Para ver mas registros: Ultimos 90 dias. Para tendencias: 12 semanas.'
  Write-Host "Ordenes historicas QA: $($produccionQa.orders.Count). Rutas QA: $($logisticaQa.routes.Count)."
  Write-Host "Ruta pendiente para registrar entrega/reprogramar: $($logisticaQa.riskRoute)."
  foreach ($indicadorQa in @($produccionQa.indicadores) + @($logisticaQa.indicadores)) {
    Write-Host "$($indicadorQa.kpi): $($indicadorQa.valor) $($indicadorQa.unidad)"
  }
  Write-Host 'Demandas: QA4-CREAR-ORDEN, QA4-MULTIPRODUCTO y QA4-PARCIAL-45.'
  Write-Host 'Orden para registrar calidad/lote y finalizar desde la pantalla: QA4-ACTIVA.'
  Write-Host 'Los valores globales tambien incluyen tus registros anteriores: consulta GUIA-QA.md.'
  Write-Host 'No se crearon avisos publicados ni mensajes externos. Las HU 410/411 requieren su prueba de integracion.'
} finally {
  $OutputEncoding = $codificacionQaAnterior
  [Console]::OutputEncoding = $codificacionConsolaQaAnterior
}
