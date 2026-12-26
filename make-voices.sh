#!/usr/bin/env bash
# Make the scary clips in sounds/. Run it again after changing the lines.
# Needs ffmpeg and uv. There are two voices per line, both from Piper's public domain models: the
# deep one (scary*.ogg, LJSpeech) and a flat, radio-like one with a hum and a
# wail under it (boiled*.ogg, Norman), after the Boiled One videos.
# Avoid the trigger words in model/keywords.txt: the bot can hear itself
# through someone else's microphone.
set -euo pipefail
cd "$(dirname "$0")"
root=$PWD
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
voice=en_US-ljspeech-high.onnx
voice2=en_US-norman-medium.onnx
base=https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US
for file in $voice $voice.json; do
  curl -fsSL -o "$tmp/$file" "$base/ljspeech/high/$file"
done
for file in $voice2 $voice2.json; do
  curl -fsSL -o "$tmp/$file" "$base/norman/medium/$file"
done

# What plays under the second voice: a low hum, hiss, and a wail that swells
# at the start and dies away.
tone() { ffmpeg -nostdin -v error -y -f lavfi -i "$1" -af "$2" "$tmp/$3.wav"; }
tone sine=f=190:r=48000:d=30 volume=0.05 h1
tone sine=f=380:r=48000:d=30 volume=0.025 h2
tone anoisesrc=r=48000:c=pink:a=0.04:s=1:d=30 volume=0.35 n
tone sine=f=800:r=48000:d=3 "vibrato=f=0.7:d=0.15,volume=0.055,afade=t=in:d=0.8,afade=t=out:st=0.9:d=1.2,atrim=0:2.2" w1
tone sine=f=1090:r=48000:d=3 "vibrato=f=0.9:d=0.12,volume=0.035,afade=t=in:d=0.8,afade=t=out:st=0.9:d=1.2,atrim=0:2.2" w2
ffmpeg -nostdin -v error -y -i "$tmp/h1.wav" -i "$tmp/h2.wav" -i "$tmp/n.wav" -i "$tmp/w1.wav" -i "$tmp/w2.wav" \
  -filter_complex amix=inputs=5:duration=longest:normalize=0 "$tmp/bed.wav"

mkdir -p sounds
rm -f sounds/*.ogg
i=0
while read -r line; do
  i=$((i + 1))
  echo "$line" | uvx --from piper-tts --with pathvalidate piper -m "$tmp/$voice" --length-scale 1.2 -f "$tmp/raw.wav" >/dev/null 2>&1
  # A slightly lowered voice, a faint deeper one under it and a short echo.
  # Anything heavier and the words get lost.
  # ffmpeg now and then hangs on these graphs, so give up and try again.
  until timeout 20 ffmpeg -nostdin -v error -y -filter_complex_threads 1 -i "$tmp/raw.wav" -filter_complex "[0]aresample=48000,asplit=2[a][b];[a]asetrate=48000*0.76,aresample=48000,atempo=1.053[a1];[b]asetrate=48000*0.57,aresample=48000,atempo=1.404[b1];[a1][b1]amix=inputs=2:weights=1 0.12:normalize=0,highpass=f=60,equalizer=f=2500:t=q:w=1:g=5,apad=pad_dur=0.6,aecho=0.9:0.85:80:0.15,loudnorm=I=-16:TP=-2,aresample=48000" \
    -ac 2 -c:a libopus -b:a 64k -frame_duration 20 "$root/sounds/scary$i.ogg"; do echo "Retrying clip $i"; done

  # The second voice: flat and slow, squeezed into a radio's range, over the
  # hum, hiss and wail made above.
  echo "$line" | uvx --from piper-tts --with pathvalidate piper -m "$tmp/$voice2" --length-scale 1.3 --noise-scale 0.25 --noise-w-scale 0.3 -f "$tmp/raw.wav" >/dev/null 2>&1
  ffmpeg -nostdin -v error -y -i "$tmp/raw.wav" -af "aresample=48000,asetrate=48000*1.22,aresample=48000,atempo=0.82,highpass=f=170,lowpass=f=3400,asoftclip=type=atan:threshold=0.5,adelay=500,apad=pad_dur=0.9,aecho=0.8:0.8:55|110:0.25|0.15" "$tmp/voice.wav"
  ffmpeg -nostdin -v error -y -i "$tmp/voice.wav" -i "$tmp/bed.wav" -filter_complex "amix=inputs=2:duration=first:normalize=0,loudnorm=I=-16:TP=-2,aresample=48000" \
    -ac 2 -c:a libopus -b:a 64k -frame_duration 20 "$root/sounds/boiled$i.ogg"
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
Your time is running out.
Do you hear that scratching?
Something is under your bed.
Lock your door.
That was never your friend.
Count again. There is one too many.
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
Go on. Say my name.
I remember what you did.
Don't blink.
The basement door is open.
Your headphones are not the only thing on your head.
I am getting hungry.
You are going to feed me.
Keep talking. I love your voices.
Midnight is coming.
Did you really think you were safe?
Turn up the volume. I want to whisper to you.
Something followed you home.
LINES
echo "Made $i lines in two voices"
