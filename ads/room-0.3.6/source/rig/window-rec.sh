#!/bin/zsh
# rec.sh NAME WINDOWID: stills of one window as fast as they come, with the time of each, until NAME/stop exists.
zmodload zsh/datetime
d=$1; w=$2; mkdir -p $d; rm -f $d/stop; : > $d/times.txt; i=0
while [ ! -f $d/stop ]; do
  f=$(printf "$d/%05d.jpg" $i); t=$EPOCHREALTIME
  screencapture -x -o -t jpg -l $w $f 2>/dev/null && echo "$i $t" >> $d/times.txt && i=$((i+1))
done
