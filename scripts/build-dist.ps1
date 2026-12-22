param([ValidateSet('all', 'pf1-v11', 'pf1-v12')][string]$Target = 'all')

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$outputRoot = Join-Path $projectRoot 'dist'
$targets = if ($Target -eq 'all') { @('pf1-v11', 'pf1-v12') } else { @($Target) }
$assets = @('module.json', 'custom-vars.mjs', 'custom-vars.css', 'editor.hbs', 'universal-rules.hbs', 'lang', 'LICENSE', 'README.md', 'CHANGELOG.md')

foreach ($track in $targets) {
    $sourceRoot = if ($track -eq 'pf1-v11') { $projectRoot } else { Join-Path $projectRoot 'pf1-v12' }
    $manifest = Get-Content -LiteralPath (Join-Path $sourceRoot 'module.json') -Raw | ConvertFrom-Json
    $stageRoot = Join-Path ([IO.Path]::GetTempPath()) ('pf1-custom-variables-dist-' + [guid]::NewGuid().ToString('N'))
    $moduleRoot = Join-Path $stageRoot $manifest.id
    $destination = Join-Path $outputRoot $track
    New-Item -ItemType Directory -Path $moduleRoot, $destination -Force | Out-Null
    $trackAssets = @($assets)
    if ($track -eq 'pf1-v12') { $trackAssets += 'actor-variables.hbs' }
    foreach ($asset in $trackAssets) {
        Copy-Item -LiteralPath (Join-Path $sourceRoot $asset) -Destination $moduleRoot -Recurse
    }
    foreach ($optional in @('PERFORMANCE.md', 'VALIDATION.md')) {
        $optionalPath = Join-Path $sourceRoot $optional
        if (Test-Path -LiteralPath $optionalPath -PathType Leaf) {
            Copy-Item -LiteralPath $optionalPath -Destination $moduleRoot
        }
    }
    $filename = '{0}-{1}-{2}.zip' -f $manifest.id, $manifest.version, $track
    $archivePath = Join-Path $stageRoot $filename
    Compress-Archive -LiteralPath $moduleRoot -DestinationPath $archivePath -CompressionLevel Optimal
    Copy-Item -LiteralPath $archivePath -Destination (Join-Path $destination $filename) -Force
    Copy-Item -LiteralPath (Join-Path $sourceRoot 'module.json') -Destination (Join-Path $destination 'module.json') -Force
    Get-Item -LiteralPath (Join-Path $destination $filename) | Select-Object FullName, Length
}
