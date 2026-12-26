#!/usr/bin/env bash
# Make the scary clips in sounds/. Run it again after changing the lines.
# Needs ffmpeg and uv. The voice is Piper's public domain LJSpeech.
# Avoid the trigger words in model/keywords.txt: the bot can hear itself
# through someone else's microphone.
set -euo pipefail
cd "$(dirname "$0")"
root=$PWD
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
voice=en_US-ljspeech-high.onnx
for file in $voice $voice.json; do
  curl -fsSL -o "$tmp/$file" "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ljspeech/high/$file"
done

mkdir -p sounds
rm -f sounds/scary*.ogg
i=0
while read -r line; do
  i=$((i + 1))
  echo "$line" | uvx --from piper-tts --with pathvalidate piper -m "$tmp/$voice" --length-scale 0.9 -f "$tmp/raw.wav" >/dev/null 2>&1
  # A deep layer, an even deeper one under it and a faint whisper, then grit and echo.
  ffmpeg -nostdin -v error -y -i "$tmp/raw.wav" -filter_complex "[0]aresample=48000,asplit=3[a][b][c];[a]asetrate=48000*0.5,aresample=48000,atempo=1.43[a1];[b]asetrate=48000*0.4,aresample=48000,atempo=1.786[b1];[c]asetrate=48000*0.75,aresample=48000,atempo=0.952,highpass=f=1500,adelay=40[c1];[a1][b1][c1]amix=inputs=3:weights=1 0.8 0.2:normalize=0,bass=g=5:f=120,tremolo=f=24:d=0.4,asoftclip=type=tanh,apad=pad_dur=1.2,aecho=0.8:0.7:70|190|430:0.45|0.3|0.2,loudnorm=I=-18:TP=-2,aresample=48000" \
    -ac 2 -c:a libopus -b:a 64k -frame_duration 20 "$root/sounds/scary$i.ogg"
done <<'LINES'
I can hear you.
I am always listening.
There is someone behind you.
Don't turn around.
You should not have come here.
I know where you sleep.
Why did you wake me?
Run.
It is already too late.
I have been watching you.
Your time is almost up.
Do you hear that scratching?
Something is under your bed.
Lock your door.
That was not your friend talking.
Count yourselves. There is one too many.
I am inside the walls.
Look out the window.
Nobody is coming to save you.
You left the light on for me. How kind.
I can smell your fear.
Come closer.
We are not alone in this call.
Who is breathing next to you?
Check behind the curtain.
I never left.
Your reflection moved without you.
The knocking is coming from inside.
Sleep well tonight. I will.
One of you will not be here tomorrow.
Say my name.
I remember what you did.
Don't blink.
The basement door is open.
Your headphones are not the only thing on your head.
I am getting hungry.
Feed me.
Keep talking. I love your voices.
Midnight is coming.
Did you really think you were safe?
Turn up the volume. I want to whisper to you.
Something followed you home.
LINES
echo "Made $i clips"
