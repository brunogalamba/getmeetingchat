#!/bin/sh
# Roda os testes de ponta a ponta em 3 partes simultâneas.
mkdir -p .tmp
pids=
for i in 1 2 3; do
  PARTE=$i npx playwright test --shard=$i/3 "$@" > .tmp/parte-$i.txt 2>&1 &
  pids="$pids $!"
done
falhou=0
for p in $pids; do wait "$p" || falhou=1; done
cat .tmp/parte-1.txt .tmp/parte-2.txt .tmp/parte-3.txt
exit $falhou
