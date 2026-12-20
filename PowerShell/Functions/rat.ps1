function rat {
    param([Parameter(Position = 0)][string]$OtpCode)

    Write-Output 'RAT: Refresh AWS Tokens'

    if (-not $OtpCode) {
        Write-Output 'No OTP code provided. Exiting.'
        return
    }

    aws_tokens_clean

    $mfaPath = Join-Path $env:USERPROFILE ".config\aws\$env:USERNAME\mfa"
    if (-not (Test-Path -LiteralPath $mfaPath)) {
        Write-Error "MFA ARN file not found: $mfaPath"
        return
    }

    $mfaArn = (Get-Content -LiteralPath $mfaPath -Raw).Trim()
    $res = aws sts get-session-token --serial-number $mfaArn --token-code $OtpCode --duration-seconds 86400
    if ($LASTEXITCODE -ne 0 -or -not $res) {
        return
    }

    $creds = ($res | ConvertFrom-Json).Credentials
    $env:AWS_ACCESS_KEY_ID = $creds.AccessKeyId
    $env:AWS_SECRET_ACCESS_KEY = $creds.SecretAccessKey
    $env:AWS_SESSION_TOKEN = $creds.SessionToken
    Write-Output 'Tokens refreshed'
}
