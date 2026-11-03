#!/bin/sh
# Builds everything the e2e stack runs. Usage: ./build.sh <path to the C# worker project>
# The C# worker left the repo when the Go worker replaced it; check it out from history, e.g.
#   git worktree add /tmp/adp-csharp dcd7c6b && ./build.sh /tmp/adp-csharp/Action-Delay-API-Worker
# Container binaries target the Docker host's architecture so neither worker runs emulated.
set -e
cd "$(dirname "$0")"
ARCH=$(docker info --format '{{.Architecture}}' | sed 's/x86_64/amd64/; s/aarch64/arm64/')
DOTNET_RID=linux-$( [ "$ARCH" = amd64 ] && echo x64 || echo arm64 )
CSHARP_WORKER=${1:?usage: ./build.sh <path to the C# worker project>}

[ -f certs/ca.crt ] || ./gen-certs.sh
mkdir -p bin
for p in fakedns testsrv; do GOOS=linux GOARCH=$ARCH CGO_ENABLED=0 go build -o bin/$p ./$p; done
for p in driver load probe; do go build -o bin/$p ./$p; done
(cd .. && GOOS=linux GOARCH=$ARCH CGO_ENABLED=0 go build -o e2e/go/worker .)
dotnet publish "$CSHARP_WORKER" -c Release -r $DOTNET_RID --self-contained true \
  -p:PublishSingleFile=true -p:RuntimeIdentifier=$DOTNET_RID -o bin/net-publish
cp bin/net-publish/Action-Delay-API-Worker net/ && cp -R bin/net-publish/Lib net/
echo "built for linux/$ARCH"
