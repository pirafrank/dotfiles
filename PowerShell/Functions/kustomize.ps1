foreach ($fn in 'kustomize', 'kust') {
    Remove-Item "function:global:$fn" -Force -ErrorAction SilentlyContinue
}

function kustomize { kubectl kustomize @args }
function kust { kubectl kustomize @args }
