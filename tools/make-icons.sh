#!/bin/sh
# Makes the app icons from the PIO seal (site/assets/pio-logo.webp): the seal centred on PIO dark green
# for phones (192, 512 and the iPhone 180), and the seal alone for browser tabs (32, 48). Needs ffmpeg.
cd "$(dirname "$0")/../site/assets" || exit 1
mk(){ ffmpeg -v error -y -f lavfi -i "color=c=0x0A3D24:s=${1}x${1}" -i pio-logo.webp -filter_complex "[1]scale=${2}:${2}:flags=lanczos[l];[0][l]overlay=(W-w)/2:(H-h)/2:format=auto,format=rgb24" -frames:v 1 "$3"; }
mk 512 368 icon-512.png && mk 192 138 icon-192.png && mk 180 140 apple-touch-icon.png
ffmpeg -v error -y -i pio-logo.webp -vf "scale=32:32:flags=lanczos,format=rgba" -frames:v 1 favicon-32.png
ffmpeg -v error -y -i pio-logo.webp -vf "scale=48:48:flags=lanczos,format=rgba" -frames:v 1 favicon-48.png
echo "icons made"
