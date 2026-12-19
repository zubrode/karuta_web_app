import argparse
import asyncio
import io
import json
import os
import re
import subprocess
import unicodedata
import wave
from pathlib import Path

import imageio_ffmpeg

# Añadir ffmpeg integrado al PATH antes de importar pydub
ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
os.environ["PATH"] = str(os.path.dirname(ffmpeg_exe)) + os.pathsep + os.environ.get("PATH", "")

import edge_tts
from dotenv import load_dotenv
from google import genai
from google.genai import types
from mutagen.mp3 import MP3
from pydub import AudioSegment
from pydub.silence import detect_leading_silence

AudioSegment.converter = ffmpeg_exe

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

JSON_PATH = BASE_DIR / "src" / "data" / "poems.json"
BATCH_PATH = BASE_DIR / "scripts" / "new_poems.json"
PUBLIC_AUDIO_DIR = BASE_DIR / "public" / "audio"
RAW_JP_DIR = BASE_DIR / "scripts" / "raw_audio" / "jp"

# Voces de respaldo con edge-tts
EDGE_VOICES = {
    "es": {"male": "es-ES-AlvaroNeural", "female": "es-ES-XimenaNeural", "rate": "-18%", "pitch": "-4Hz"},
    "jp": {"male": "ja-JP-KeitaNeural", "female": "ja-JP-NanamiNeural", "rate": "-18%", "pitch": "-2Hz"},
}

# Configuración de Gemini TTS
GEMINI_ES_VOICES = {
    "male": "Charon",
    "female": "Aoede",
}
GEMINI_TTS_MODEL = "gemini-2.5-flash-preview-tts"
GEMINI_ES_SPEED = 1.14  # Velocidad español (1.0 = original)

# Configuración del Joka (Naniwa-zu ni)
JOKA_VOICE = "Aoede"  # Cambia a "Charon" si tus audios reales son de voz masculina
JOKA_TEXT = (
    "なにはづに\n"
    "さくやこのはな\n"
    "ふゆごもり\n\n"
    "いまははるべと\n"
    "さくやこのはな"
)


def load_audio_with_ffmpeg(file_path: Path) -> AudioSegment:
    """Decodifica cualquier audio (mp3, ogg, m4a, wav) a WAV en memoria usando ffmpeg_exe sin necesitar ffprobe."""
    cmd = [
        ffmpeg_exe,
        "-y",
        "-i", str(file_path),
        "-f", "wav",
        "-acodec", "pcm_s16le",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True)
    return AudioSegment.from_wav(io.BytesIO(proc.stdout))


def bytes_to_audio_segment(audio_bytes: bytes, ext: str = "mp3") -> AudioSegment:
    """Decodifica bytes de audio (mp3/wav) usando ffmpeg_exe sin necesitar ffprobe."""
    cmd = [
        ffmpeg_exe,
        "-y",
        "-f", ext,
        "-i", "pipe:0",
        "-f", "wav",
        "-acodec", "pcm_s16le",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, input=audio_bytes, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True)
    return AudioSegment.from_wav(io.BytesIO(proc.stdout))


def get_gemini_client() -> genai.Client | None:
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        return None
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(api_version="v1alpha", timeout=180000),
    )


def normalize_word(word: str) -> str:
    without_accents = "".join(
        c for c in unicodedata.normalize("NFD", word.lower())
        if unicodedata.category(c) != "Mn"
    )
    return re.sub(r"[¿?¡!.,;:()\"'—-]", "", without_accents).strip()


def get_norm_words(poem: dict) -> list[str]:
    full_text = " ".join(poem["kamiNoKu"]["lines"] + poem["shimoNoKu"]["lines"])
    return [normalize_word(w) for w in full_text.split() if normalize_word(w)]


def filter_duplicate_or_prefix_poems(es_poems: list[dict]) -> list[dict]:
    kept: list[dict] = []
    kept_words: list[list[str]] = []

    for p in es_poems:
        words = get_norm_words(p)
        if not words:
            continue

        is_redundant = False
        for existing in kept_words:
            min_len = min(len(words), len(existing))
            if words[:min_len] == existing[:min_len]:
                is_redundant = True
                break

        if not is_redundant:
            kept.append(p)
            kept_words.append(words)

    return kept


def compute_all_spanish_kimariji(es_poems: list[dict]) -> None:
    tokenized = []
    for p in es_poems:
        full_text = " ".join(p["kamiNoKu"]["lines"] + p["shimoNoKu"]["lines"])
        raw_words = [w for w in full_text.split() if normalize_word(w)]
        norm_words = [normalize_word(w) for w in raw_words]
        tokenized.append({
            "poem": p,
            "raw": raw_words,
            "norm": norm_words,
        })

    for i, cur in enumerate(tokenized):
        for k in range(1, len(cur["norm"]) + 1):
            prefix_norm = cur["norm"][:k]
            collision = any(
                i != j and other["norm"][:k] == prefix_norm
                for j, other in enumerate(tokenized)
            )
            if not collision:
                display_str = " ".join(cur["raw"][:k]).rstrip(".,;:")
                text_str = " ".join(prefix_norm)
                cur["poem"]["kimariji"] = {
                    "text": text_str,
                    "display": display_str,
                    "length": len(text_str),
                }
                break


def build_edge_recitation_text(poem: dict) -> str:
    if poem["deck"] == "jp":
        kami = "、\n".join(poem["kamiNoKu"]["kana"].split(" ")) + "。"
        shimo = "、\n".join(poem["shimoNoKu"]["kana"].split(" ")) + "。"
        return f"{kami}\n\n{shimo}"

    def format_es_line(line: str) -> str:
        clean = line.rstrip(".,;:")
        return clean if clean.endswith(("!", "?")) else f"{clean}..."

    kami = "\n".join(format_es_line(l) for l in poem["kamiNoKu"]["lines"])
    shimo = "\n".join(format_es_line(l) for l in poem["shimoNoKu"]["lines"])
    return f"{kami}\n\n\n{shimo}"


def adjust_speed_and_export(audio: AudioSegment, out_path: Path, speed: float = 1.0) -> None:
    if speed > 1.0:
        audio = audio.speedup(playback_speed=speed, chunk_size=100, crossfade=15)
    elif 0.5 <= speed < 1.0:
        slowed = audio._spawn(audio.raw_data, overrides={"frame_rate": int(audio.frame_rate * speed)})
        audio = slowed.set_frame_rate(audio.frame_rate)

    audio.export(str(out_path), format="mp3", bitrate="128k")


def pcm_to_mp3(pcm_bytes: bytes, out_path: Path, sample_rate: int = 24000, speed: float = 1.0) -> None:
    wav_buffer = io.BytesIO()
    with wave.open(wav_buffer, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_bytes)
    wav_buffer.seek(0)

    audio = AudioSegment.from_wav(wav_buffer)
    adjust_speed_and_export(audio, out_path, speed=speed)


def generate_spanish_gemini_tts(client: genai.Client, poem: dict, out_path: Path) -> None:
    voice_name = GEMINI_ES_VOICES["male"]
    kami = "\n".join(poem["kamiNoKu"]["lines"])
    shimo = "\n".join(poem["shimoNoKu"]["lines"])

    prompt = (
        "Recita estos versos en español de España con tono elegante, sobrio y expresivo, "
        "marcando suavemente la cadencia de cada verso sin exagerar ni alargar las palabras. "
        "Haz una breve pausa entre la primera y la segunda estrofa:\n\n"
        f"{kami}\n\n{shimo}"
    )

    response = client.models.generate_content(
        model=GEMINI_TTS_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_modalities=["AUDIO"],
            speech_config=types.SpeechConfig(
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(
                        voice_name=voice_name
                    )
                )
            ),
        ),
    )

    part = response.candidates[0].content.parts[0]
    audio_bytes = part.inline_data.data
    mime_type = getattr(part.inline_data, "mime_type", "") or ""

    rate_match = re.search(r"rate=(\d+)", mime_type)
    sample_rate = int(rate_match.group(1)) if rate_match else 24000

    if "mp3" in mime_type or "mpeg" in mime_type:
        audio = bytes_to_audio_segment(audio_bytes, ext="mp3")
        adjust_speed_and_export(audio, out_path, speed=GEMINI_ES_SPEED)
    elif "wav" in mime_type:
        audio = AudioSegment.from_wav(io.BytesIO(audio_bytes))
        adjust_speed_and_export(audio, out_path, speed=GEMINI_ES_SPEED)
    else:
        pcm_to_mp3(audio_bytes, out_path, sample_rate=sample_rate, speed=GEMINI_ES_SPEED)


def generate_joka_audio(client: genai.Client) -> None:
    """Genera el poema introductorio oficial (Naniwa-zu ni) en public/audio/jp/jp-000.mp3."""
    out_dir = PUBLIC_AUDIO_DIR / "jp"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / "jp-000.mp3"

    prompt = (
        "Recita este poema waka introductorio (Joka) en japonés clásico con el estilo tradicional "
        "de lectura de karuta competitivo (yomiage): voz clara, solemne, melódica y pausada, "
        "alargando suavemente la vocal final de cada verso y haciendo una pausa marcada antes de los dos últimos versos. "
        "Lee únicamente el poema:\n\n"
        f"{JOKA_TEXT}"
    )

    print("  [>] Generando Joka (jp-000.mp3) con Gemini TTS...", flush=True)
    response = client.models.generate_content(
        model=GEMINI_TTS_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_modalities=["AUDIO"],
            speech_config=types.SpeechConfig(
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(
                        voice_name=JOKA_VOICE
                    )
                )
            ),
        ),
    )

    part = response.candidates[0].content.parts[0]
    audio_bytes = part.inline_data.data
    mime_type = getattr(part.inline_data, "mime_type", "") or ""
    rate_match = re.search(r"rate=(\d+)", mime_type)
    sample_rate = int(rate_match.group(1)) if rate_match else 24000

    if "mp3" in mime_type or "mpeg" in mime_type:
        audio = bytes_to_audio_segment(audio_bytes, ext="mp3")
    elif "wav" in mime_type:
        audio = AudioSegment.from_wav(io.BytesIO(audio_bytes))
    else:
        wav_buffer = io.BytesIO()
        with wave.open(wav_buffer, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sample_rate)
            wf.writeframes(audio_bytes)
        wav_buffer.seek(0)
        audio = AudioSegment.from_wav(wav_buffer)

    if audio.dBFS != float("-inf"):
        audio = audio.apply_gain(-16.0 - audio.dBFS)

    audio.export(str(out_path), format="mp3", bitrate="128k")
    info = MP3(str(out_path))
    print(f"  [+] Joka listo en {out_path} ({int(round(info.info.length * 1000))} ms)", flush=True)


def find_raw_japanese_audio(number: int) -> Path | None:
    if not RAW_JP_DIR.exists():
        return None
    candidates = [
        f"{number:03d}",
        f"{number}",
        f"jp-{number:03d}",
        f"ja-{number:03d}",
    ]
    for stem in candidates:
        for ext in (".mp3", ".wav", ".ogg", ".m4a"):
            p = RAW_JP_DIR / f"{stem}{ext}"
            if p.exists():
                return p
    return None


def process_raw_japanese_audio(raw_path: Path, out_path: Path) -> None:
    """Conserva la lectura íntegra (doble lectura oficial), limpia silencio inicial/final y normaliza volumen."""
    audio = load_audio_with_ffmpeg(raw_path)

    start_trim = max(0, detect_leading_silence(audio, silence_threshold=-40.0) - 100)
    end_trim = max(0, detect_leading_silence(audio.reverse(), silence_threshold=-40.0) - 150)
    trimmed = audio[start_trim : len(audio) - end_trim] if (start_trim + end_trim) < len(audio) else audio

    if trimmed.dBFS != float("-inf"):
        change_in_dbfs = -16.0 - trimmed.dBFS
        trimmed = trimmed.apply_gain(change_in_dbfs)

    trimmed.export(str(out_path), format="mp3", bitrate="128k")


async def ensure_audio(
    poem: dict,
    gemini_client: genai.Client | None,
    use_gemini: bool = True,
    force: bool = False,
) -> tuple[int, str]:
    deck = poem["deck"]
    out_dir = PUBLIC_AUDIO_DIR / deck
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / f"{poem['id']}.mp3"

    if out_path.exists() and not force:
        info = MP3(str(out_path))
        return int(round(info.info.length * 1000)), "cached"

    # 1. Mazo japonés: priorizar audio real importado desde scripts/raw_audio/jp/
    if deck == "jp":
        raw_jp = find_raw_japanese_audio(poem["number"])
        if raw_jp:
            process_raw_japanese_audio(raw_jp, out_path)
            info = MP3(str(out_path))
            dur_ms = int(round(info.info.length * 1000))
            print(f"  [+] Importado real JP: {out_path.name} ({dur_ms / 1000:.1f}s desde {raw_jp.name})", flush=True)
            return dur_ms, "raw_jp"

    # 2. Mazo español: usar Gemini TTS (si se agota la cuota diaria, detenerse sin mezclar edge-tts)
    if deck == "es" and use_gemini and gemini_client is not None:
        try:
            print(f"  [>] Solicitando Gemini TTS para {poem['id']}...", flush=True)
            generate_spanish_gemini_tts(gemini_client, poem, out_path)
            print(f"  [+] Generado Gemini TTS: {out_path.name}", flush=True)
            info = MP3(str(out_path))
            return int(round(info.info.length * 1000)), "gemini"
        except Exception as exc:
            err_msg = str(exc)
            if "429" in err_msg or "RESOURCE_EXHAUSTED" in err_msg:
                print(f"  [!] Cuota diaria de Gemini TTS agotada en {poem['id']}. Deteniendo para no mezclar voces.", flush=True)
                return 0, "quota_exceeded"
            print(f"  [!] Error temporal/timeout de Gemini en {poem['id']} ({exc}). Saltando sin guardar edge-tts...", flush=True)
            return 0, "cached"

    # 3. Respaldo con edge-tts
    cfg = EDGE_VOICES[deck]
    voice = cfg["female"] if (deck == "jp" and poem["number"] % 2 != 0) or (deck == "es" and poem["number"] % 2 == 0) else cfg["male"]
    text = build_edge_recitation_text(poem)
    communicate = edge_tts.Communicate(text=text, voice=voice, rate=cfg["rate"], pitch=cfg["pitch"])
    await communicate.save(str(out_path))
    print(f"  [+] Generado edge-tts: {deck}/{out_path.name}", flush=True)

    info = MP3(str(out_path))
    return int(round(info.info.length * 1000)), "edge"


async def main() -> None:
    parser = argparse.ArgumentParser(description="Construye poems.json y audios para Karuta.")
    parser.add_argument("--deck", choices=["all", "es", "jp"], default="all", help="Mazo a procesar")
    parser.add_argument("--limit", type=int, default=0, help="Máximo de audios nuevos a generar (0 = sin límite)")
    parser.add_argument("--force", action="store_true", help="Regenerar audios aunque ya existan")
    parser.add_argument("--no-gemini", action="store_true", help="Forzar edge-tts en lugar de Gemini TTS")
    parser.add_argument("--generate-joka", action="store_true", help="Generar jp-000.mp3 (Naniwa-zu ni) con Gemini TTS")
    args = parser.parse_args()

    gemini_client = None if args.no_gemini else get_gemini_client()

    if args.generate_joka:
        if gemini_client is None:
            print("Error: Necesitas GEMINI_API_KEY en .env para generar el Joka.", flush=True)
        else:
            generate_joka_audio(gemini_client)
        return

    with open(JSON_PATH, "r", encoding="utf-8") as f:
        poems = json.load(f)

    jp_poems = [p for p in poems if p["deck"] == "jp"]
    es_poems = [p for p in poems if p["deck"] == "es"]
    es_poems.sort(key=lambda p: p["number"])

    if BATCH_PATH.exists():
        with open(BATCH_PATH, "r", encoding="utf-8") as f:
            new_items = json.load(f)
        es_poems.extend([p for p in new_items if p.get("deck") == "es"])

    before_count = len(es_poems)
    es_poems = filter_duplicate_or_prefix_poems(es_poems)
    removed = before_count - len(es_poems)
    if removed:
        print(f"Descartados {removed} poemas duplicados o solapados.", flush=True)

    for idx, p in enumerate(es_poems, start=1):
        new_id = f"es-{idx:03d}"
        p["number"] = idx
        p["id"] = new_id
        p["audio"]["src"] = f"/audio/es/{new_id}.mp3"

    compute_all_spanish_kimariji(es_poems)
    print(f"Kimariji recalculados sin ambigüedades para {len(es_poems)} poemas en español.", flush=True)

    all_poems = sorted(jp_poems + es_poems, key=lambda p: (0 if p["deck"] == "jp" else 1, p["number"]))

    if not args.no_gemini and gemini_client is None:
        print("Aviso: No se encontró GEMINI_API_KEY en .env; se usará edge-tts.", flush=True)

    generated_count = 0
    for poem in all_poems:
        if args.deck != "all" and poem["deck"] != args.deck:
            continue
        if args.limit > 0 and generated_count >= args.limit:
            continue

        duration_ms, source = await ensure_audio(
            poem,
            gemini_client=gemini_client,
            use_gemini=not args.no_gemini,
            force=args.force,
        )

        if source == "quota_exceeded":
            break

        poem["audio"]["durationMs"] = duration_ms

        if source != "cached":
            generated_count += 1
            with open(JSON_PATH, "w", encoding="utf-8") as f:
                json.dump(all_poems, f, ensure_ascii=False, indent=2)

            if source == "gemini":
                await asyncio.sleep(4.5)
            elif source == "edge":
                await asyncio.sleep(0.4)

    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(all_poems, f, ensure_ascii=False, indent=2)

    print(f"Todo listo -> Japonés: {len(jp_poems)}/100 | Español: {len(es_poems)}/100 (procesados: {generated_count}).", flush=True)


if __name__ == "__main__":
    asyncio.run(main())