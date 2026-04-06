"""
D-ID Avatar Animation Script
Israeli Solopreneur OS — Instructor Video Generator

This script:
1. Takes a base instructor image (from Midjourney/generated)
2. Takes a Hebrew audio file (from ElevenLabs voice clone)
3. Submits to D-ID API for lip-sync animation
4. Polls until complete and downloads the output video

Usage:
    python did-avatar-script.py \
        --image path/to/instructor.jpg \
        --audio path/to/hebrew-audio.mp3 \
        --output path/to/output.mp4 \
        --script path/to/script.txt   (optional, generates audio via ElevenLabs)

Requirements:
    pip install requests python-dotenv tqdm
"""

import os
import sys
import time
import argparse
import requests
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

# ─── Configuration ────────────────────────────────────────────────────────────

DID_API_KEY        = os.getenv("DID_API_KEY")           # Your D-ID API key
ELEVENLABS_API_KEY = os.getenv("ELEVENLABS_API_KEY")    # ElevenLabs API key
ELEVENLABS_VOICE_ID = os.getenv("ELEVENLABS_VOICE_ID", "21m00Tcm4TlvDq8ikWAM")  # Default: Rachel

DID_BASE_URL       = "https://api.d-id.com"
ELEVENLABS_BASE_URL = "https://api.elevenlabs.io/v1"

MAX_POLL_ATTEMPTS  = 60   # Max times to poll D-ID for status
POLL_INTERVAL_SEC  = 5    # Seconds between polls


# ─── ElevenLabs: Text → Hebrew Audio ─────────────────────────────────────────

def generate_hebrew_audio(script_text: str, output_audio_path: str) -> str:
    """
    Generate Hebrew audio from script text using ElevenLabs.
    Returns path to the generated audio file.
    """
    if not ELEVENLABS_API_KEY:
        raise ValueError("ELEVENLABS_API_KEY not set in environment")

    print(f"[ElevenLabs] Generating Hebrew audio for {len(script_text)} characters...")

    url = f"{ELEVENLABS_BASE_URL}/text-to-speech/{ELEVENLABS_VOICE_ID}"

    headers = {
        "xi-api-key": ELEVENLABS_API_KEY,
        "Content-Type": "application/json",
    }

    payload = {
        "text": script_text,
        "model_id": "eleven_multilingual_v2",  # Supports Hebrew
        "voice_settings": {
            "stability": 0.65,
            "similarity_boost": 0.80,
            "style": 0.35,
            "use_speaker_boost": True,
        },
    }

    response = requests.post(url, json=payload, headers=headers, stream=True)

    if response.status_code != 200:
        raise RuntimeError(
            f"ElevenLabs API error {response.status_code}: {response.text}"
        )

    with open(output_audio_path, "wb") as f:
        for chunk in response.iter_content(chunk_size=4096):
            f.write(chunk)

    print(f"[ElevenLabs] Audio saved to: {output_audio_path}")
    return output_audio_path


# ─── D-ID: Upload Image ────────────────────────────────────────────────────────

def upload_image_to_did(image_path: str) -> str:
    """
    Upload base instructor image to D-ID and return the image URL.
    D-ID requires the image to be hosted (returns a CDN URL).
    """
    if not DID_API_KEY:
        raise ValueError("DID_API_KEY not set in environment")

    print(f"[D-ID] Uploading image: {image_path}")

    url = f"{DID_BASE_URL}/images"
    headers = {
        "Authorization": f"Basic {DID_API_KEY}",
    }

    with open(image_path, "rb") as img_file:
        files = {"image": (Path(image_path).name, img_file, "image/jpeg")}
        response = requests.post(url, headers=headers, files=files)

    if response.status_code not in (200, 201):
        raise RuntimeError(
            f"D-ID image upload error {response.status_code}: {response.text}"
        )

    data = response.json()
    image_url = data.get("url")
    print(f"[D-ID] Image uploaded: {image_url}")
    return image_url


# ─── D-ID: Upload Audio ────────────────────────────────────────────────────────

def upload_audio_to_did(audio_path: str) -> str:
    """
    Upload Hebrew audio file to D-ID and return the audio URL.
    """
    print(f"[D-ID] Uploading audio: {audio_path}")

    url = f"{DID_BASE_URL}/audios"
    headers = {
        "Authorization": f"Basic {DID_API_KEY}",
    }

    with open(audio_path, "rb") as audio_file:
        files = {"audio": (Path(audio_path).name, audio_file, "audio/mpeg")}
        response = requests.post(url, headers=headers, files=files)

    if response.status_code not in (200, 201):
        raise RuntimeError(
            f"D-ID audio upload error {response.status_code}: {response.text}"
        )

    data = response.json()
    audio_url = data.get("url")
    print(f"[D-ID] Audio uploaded: {audio_url}")
    return audio_url


# ─── D-ID: Create Talk (Lip-Sync Video) ──────────────────────────────────────

def create_did_talk(image_url: str, audio_url: str) -> str:
    """
    Submit a D-ID 'talk' job (lip-sync animation).
    Returns the talk ID for polling.
    """
    print("[D-ID] Creating lip-sync talk job...")

    url = f"{DID_BASE_URL}/talks"
    headers = {
        "Authorization": f"Basic {DID_API_KEY}",
        "Content-Type": "application/json",
    }

    payload = {
        "source_url": image_url,
        "script": {
            "type": "audio",
            "audio_url": audio_url,
        },
        "config": {
            "fluent": True,           # Smoother lip movements
            "pad_audio": 0.0,
            "stitch": True,           # Blend avatar into original background
            "result_format": "mp4",
        },
        "driver_url": "bank://lively/driver-06",  # Expressive driver
    }

    response = requests.post(url, json=payload, headers=headers)

    if response.status_code not in (200, 201):
        raise RuntimeError(
            f"D-ID talk creation error {response.status_code}: {response.text}"
        )

    data = response.json()
    talk_id = data.get("id")
    print(f"[D-ID] Talk job created. ID: {talk_id}")
    return talk_id


# ─── D-ID: Poll for Completion ────────────────────────────────────────────────

def poll_did_talk(talk_id: str) -> str:
    """
    Poll D-ID until the talk is done. Returns the result video URL.
    """
    url = f"{DID_BASE_URL}/talks/{talk_id}"
    headers = {
        "Authorization": f"Basic {DID_API_KEY}",
    }

    print(f"[D-ID] Polling for completion (talk ID: {talk_id})...")

    for attempt in range(1, MAX_POLL_ATTEMPTS + 1):
        response = requests.get(url, headers=headers)

        if response.status_code != 200:
            raise RuntimeError(
                f"D-ID poll error {response.status_code}: {response.text}"
            )

        data = response.json()
        status = data.get("status")

        print(f"  [{attempt}/{MAX_POLL_ATTEMPTS}] Status: {status}")

        if status == "done":
            result_url = data.get("result_url")
            print(f"[D-ID] Video ready: {result_url}")
            return result_url

        if status == "error":
            error = data.get("error", {})
            raise RuntimeError(f"D-ID processing error: {error}")

        time.sleep(POLL_INTERVAL_SEC)

    raise TimeoutError(
        f"D-ID talk did not complete after {MAX_POLL_ATTEMPTS * POLL_INTERVAL_SEC}s"
    )


# ─── Download Final Video ──────────────────────────────────────────────────────

def download_video(video_url: str, output_path: str) -> None:
    """Download the final lip-synced video from D-ID CDN."""
    print(f"[Download] Fetching video from {video_url}")

    response = requests.get(video_url, stream=True)

    if response.status_code != 200:
        raise RuntimeError(f"Failed to download video: {response.status_code}")

    total = int(response.headers.get("content-length", 0))
    downloaded = 0

    with open(output_path, "wb") as f:
        for chunk in response.iter_content(chunk_size=8192):
            f.write(chunk)
            downloaded += len(chunk)
            if total:
                pct = downloaded / total * 100
                print(f"\r  Progress: {pct:.1f}%", end="", flush=True)

    print(f"\n[Download] Saved to: {output_path}")


# ─── Main Pipeline ────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(
        description="Generate lip-synced instructor video using D-ID + ElevenLabs"
    )
    parser.add_argument("--image", required=True, help="Path to instructor base image (JPG/PNG)")
    parser.add_argument("--audio", help="Path to pre-generated Hebrew audio file (MP3)")
    parser.add_argument("--script", help="Path to Hebrew script text file (used to generate audio via ElevenLabs)")
    parser.add_argument("--output", default="output-video.mp4", help="Output video file path")
    args = parser.parse_args()

    # Validate inputs
    if not os.path.exists(args.image):
        print(f"Error: Image file not found: {args.image}")
        sys.exit(1)

    if not args.audio and not args.script:
        print("Error: Provide either --audio (pre-recorded) or --script (for ElevenLabs TTS)")
        sys.exit(1)

    audio_path = args.audio

    # Step 1: Generate audio from script if no audio provided
    if not audio_path:
        with open(args.script, "r", encoding="utf-8") as f:
            script_text = f.read()

        audio_path = args.output.replace(".mp4", "-audio.mp3")
        generate_hebrew_audio(script_text, audio_path)

    # Step 2: Upload image to D-ID
    image_url = upload_image_to_did(args.image)

    # Step 3: Upload audio to D-ID
    audio_url = upload_audio_to_did(audio_path)

    # Step 4: Create lip-sync talk job
    talk_id = create_did_talk(image_url, audio_url)

    # Step 5: Poll until done
    video_url = poll_did_talk(talk_id)

    # Step 6: Download result
    download_video(video_url, args.output)

    print(f"\n✓ Done! Instructor video saved to: {args.output}")
    print("  Next step: Upload to your LMS or video CDN.")


if __name__ == "__main__":
    main()
