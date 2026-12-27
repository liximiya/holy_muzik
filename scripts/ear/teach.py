"""Teaches the little net with which the app hears where the lines of a song begin.

    python scripts/ear/teach.py <folder> <holy_ear.bin>

The folder holds songs with their words: `name.m4a` (or mp3, ogg, opus, flac) beside `name.lrc`.
The timestamps of the words may be wrong by seconds, because two big models find the right ones:
Demucs separates the voice from the music, and MMS ties every line to it. What they find is kept in
the folder in `name.npz`, so the next start is quick. People love songs that are sped up or slowed
down, so the net hears every song like that as well.

Bands.kt and LineNet.kt do in the app what `bands` and `LineNet` do here. Change both together.
"""

import re
import sys
import unicodedata
from pathlib import Path

import av
import numpy as np
import torch
import torch.nn.functional as F
from torch import nn

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
PER_SECOND = 50
SOUNDS = {".m4a", ".mp3", ".ogg", ".opus", ".flac"}

# --- What is known about a song ------------------------------------------------------------------

# Hertz. The bands are narrow where the voice is and wide above it.
EDGES = [100, 200, 300, 400, 510, 630, 770, 920, 1080, 1270, 1480]
EDGES += [1720, 2000, 2320, 2700, 3150, 3700, 4400, 5300, 6400, 7700]
RATE, WINDOW, HOP = 16000, 1024, 16000 // PER_SECOND

CYRILLIC = "а a б b в v г g д d е e ж zh з z и i й y к k л l м m н n о o п p р r с s т t у u ф f х kh"
CYRILLIC += " ц ts ч ch ш sh щ shch ы y э e ю yu я ya ё yo і i ї yi є ye ґ g ә a ғ g қ q ң ng ө o ү u ұ u һ h"
LATIN = dict(zip(CYRILLIC.split()[::2], CYRILLIC.split()[1::2]))


def read(file: Path, rate: int) -> np.ndarray:
    """Both channels of a song."""
    resampler = av.AudioResampler(format="fltp", layout="stereo", rate=rate)
    with av.open(str(file)) as sound:
        parts = [part.to_ndarray() for frame in sound.decode(audio=0) for part in resampler.resample(frame)]
    return np.concatenate(parts, axis=1)


def bands(sound: np.ndarray) -> np.ndarray:
    """How loud twenty bands are in the middle of the stereo picture and at its sides."""
    sound = np.pad(sound, ((0, 0), (WINDOW // 2, WINDOW // 2)))
    frequencies = np.fft.rfftfreq(WINDOW, 1 / RATE)
    masks = [(frequencies >= low) & (frequencies < high) for low, high in zip(EDGES, EDGES[1:])]
    out = []
    for first in range(0, sound.shape[1] - WINDOW, HOP * 2000):
        starts = np.arange(first, min(first + HOP * 2000, sound.shape[1] - WINDOW), HOP)
        pieces = np.arange(WINDOW)[None] + starts[:, None]
        left, right = (np.fft.rfft(channel[pieces] * np.hanning(WINDOW), axis=1) for channel in sound)
        both = [np.abs(left + right) ** 2 / 4, np.abs(left - right) ** 2 / 4]
        out.append(np.stack([power[:, mask].sum(1) for power in both for mask in masks], 1))
    return np.concatenate(out).astype(np.float32)


def echo(sound: np.ndarray, chance: np.random.Generator) -> np.ndarray:
    """The same sound in a big empty hall."""
    size = int(RATE * chance.uniform(1.2, 3.2))
    tail = chance.normal(size=(2, size)) * np.exp(-6.9 * np.arange(size) / size)
    tail[:, : int(RATE * chance.uniform(0.005, 0.04))] = 0
    tail *= chance.uniform(0.15, 0.55) / np.linalg.norm(tail, axis=1, keepdims=True)
    whole = 2 ** int(np.ceil(np.log2(sound.shape[1] + size)))
    wet = np.fft.irfft(np.fft.rfft(sound, whole) * np.fft.rfft(tail, whole), whole)
    return sound + wet[:, : sound.shape[1]].astype(np.float32)


def edits(file: Path, chance: np.random.Generator) -> dict[str, np.ndarray]:
    """The bands of the song as people upload it: twice sped up and twice slowed down."""
    out: dict[str, np.ndarray] = {}
    for number, (least, most) in enumerate([(1.08, 1.32), (0.78, 0.93)] * 2):
        speed = chance.uniform(least, most)
        # Fewer samples a second, played as if there were as many as always.
        sound = read(file, round(RATE / speed))
        if speed < 1 and chance.random() < 0.65:
            sound = echo(sound, chance)
        out[f"bands{number}"], out[f"speed{number}"] = bands(sound), np.array(speed)
    return out


def words_of(file: Path) -> list[str]:
    lines = (re.sub(r"\[[^\]]*\]|<[^>]*>", "", line).strip() for line in file.read_text("utf-8").split("\n"))
    return [line for line in lines if line]


def letters(word: str) -> str:
    latin = "".join(LATIN.get(letter, letter) for letter in word.lower())
    return re.sub(r"[^a-z']", "", unicodedata.normalize("NFKD", latin))


class Teacher:
    """The two big models. A video card needs about ten seconds for a song."""

    def __init__(self) -> None:
        import torchaudio
        from demucs.pretrained import get_model

        self.audio = torchaudio
        self.separator = get_model("htdemucs").to(DEVICE).eval()
        aligner = torchaudio.pipelines.MMS_FA
        self.letters = aligner.get_dict(star="*")
        self.reader = aligner.get_model(with_star=True).to(DEVICE).eval()

    @torch.no_grad()
    def voice(self, file: Path) -> torch.Tensor:
        from demucs.apply import apply_model

        sound = torch.from_numpy(read(file, 44100))
        level = sound.mean(0)
        sound = (sound - level.mean()) / (level.std() + 1e-8)
        parts = apply_model(self.separator, sound[None].to(DEVICE), device=DEVICE, overlap=0.1)[0]
        voice = parts[self.separator.sources.index("vocals")].mean(0, keepdim=True)
        return self.audio.functional.resample(voice, 44100, RATE)

    @torch.no_grad()
    def lines(self, voice: torch.Tensor, words: list[str]) -> np.ndarray:
        """When each line begins, and how sure that is. Before every line anything may be sung."""
        # Half a window more on both sides, so that every piece has an answer for each of its moments.
        pieces = [F.pad(piece, (40, 40)) for piece in voice.split(RATE * 30, 1)]
        heard = torch.cat([self.reader(piece)[0][0].cpu() for piece in pieces if piece.shape[1] > 800])
        tokens, firsts = [], []
        for line in words:
            text = [letters(word) for word in re.split(r"[\s\-–—/]+", re.sub(r"\([^)]*\)", " ", line))]
            text = [[self.letters[letter] for letter in word if letter in self.letters] for word in text if word]
            tokens.append(self.letters["*"])
            firsts.append((len(tokens), len(text[0])) if text and text[0] else None)
            tokens += [letter for word in text for letter in word]
        align = self.audio.functional.forced_align
        path, scores = align(heard[None], torch.tensor([tokens], dtype=torch.int32), blank=0)
        spans = self.audio.functional.merge_tokens(path[0], scores[0].exp())
        out = np.full((len(words), 2), np.nan, np.float32)
        for line, first in enumerate(firsts):
            if first:
                found = spans[first[0] : first[0] + first[1]]
                out[line] = found[0].start / PER_SECOND, np.mean([span.score for span in found])
        return out


def look_at(folder: Path) -> list[list[dict[str, np.ndarray]]]:
    """Every song, and after it the same one sped up and slowed down."""
    teacher, songs, chance = None, [], np.random.default_rng(0)
    for file in sorted(folder.iterdir()):
        words, kept = file.with_suffix(".lrc"), file.with_suffix(".npz")
        if file.suffix.lower() not in SOUNDS or not words.exists():
            continue
        if not kept.exists():
            teacher = teacher or Teacher()
            voice = teacher.voice(file)
            loudness = voice[0].unfold(0, HOP, HOP).pow(2).mean(1).sqrt().cpu().numpy()
            lines = teacher.lines(voice, words_of(words))
            sounds = {"bands": bands(read(file, RATE)), **edits(file, chance)}
            np.savez_compressed(kept, voice=loudness, lines=lines, **sounds)
            print(file.stem, f"{np.mean(lines[:, 1] > SURE):.0%} of the lines are recognised", flush=True)
        song = dict(np.load(kept))
        songs.append([prepare(song)] + [prepare(at_speed(song, number)) for number in range(4)])
    return [versions for versions in songs if len(versions[0]["known"]) >= 6]


def at_speed(song: dict[str, np.ndarray], number: int) -> dict[str, np.ndarray]:
    energy, speed = song[f"bands{number}"], float(song[f"speed{number}"])
    times = np.arange(min(len(energy), int(len(song["voice"]) / speed))) * speed
    lines = song["lines"].copy()
    lines[:, 0] = (lines[:, 0] - LATE) / speed + LATE
    voice = np.interp(times, np.arange(len(song["voice"])), song["voice"])
    return {"bands": energy, "voice": voice, "lines": lines}


# --- What the net has to learn -------------------------------------------------------------------

SURE = 0.35
# The big model is late by so much: it waits for the first letter to sound in full.
LATE = 0.08


def inputs(energy: np.ndarray) -> np.ndarray:
    """Every band by how much louder or quieter it is than usual in this song."""
    middle = energy[:, : len(EDGES) - 1].mean(0)
    loud = np.log(energy + 1e-3 * np.concatenate([middle, middle]) + 1e-9)
    return ((loud - loud.mean(0)) / (loud.std(0) + 0.3)).astype(np.float32)


def prepare(song: dict[str, np.ndarray]) -> dict[str, np.ndarray]:
    count = min(len(song["bands"]), len(song["voice"]))
    loudness = song["voice"][:count] / (np.percentile(song["voice"], 95) + 1e-6)
    time = np.arange(count) / PER_SECOND
    known = [begin - LATE for begin, sure in song["lines"] if sure >= SURE]
    begins, counts = np.zeros(count, np.float32), np.ones(count, np.float32)
    # Near a line that was not recognised nobody knows whether something begins.
    for begin, sure in song["lines"]:
        if not sure >= SURE and not np.isnan(begin):
            counts[np.abs(time - begin + LATE) < 1.2] = 0
    for begin in known:
        begins = np.maximum(begins, np.exp(-(((time - begin) / 0.06) ** 2) / 2))
        counts[np.abs(time - begin) < 0.3] = 1
    return {
        "bands": inputs(song["bands"][:count]),
        "voice": np.clip(np.log(loudness + 0.01) / np.log(100) + 1, 0, 1).astype(np.float32),
        "begins": begins.astype(np.float32),
        "counts": counts,
        "known": np.array(known),
    }


class LineNet(nn.Module):
    """Tells how loud the voice is and whether a line begins. The app needs only the second answer."""

    CELLS, REACH = 24, (1, 2, 4, 8, 16, 32)

    def __init__(self) -> None:
        super().__init__()
        sizes = [2 * (len(EDGES) - 1)] + [self.CELLS] * len(self.REACH)
        self.layers = nn.ModuleList(
            nn.Conv1d(size, self.CELLS, 3, dilation=reach, padding=reach) for size, reach in zip(sizes, self.REACH)
        )
        self.last = nn.Conv1d(self.CELLS, 2, 1)

    def forward(self, signal: torch.Tensor) -> torch.Tensor:
        for number, layer in enumerate(self.layers):
            signal = F.relu(layer(signal)) + (signal if number else 0)
        return self.last(signal)

    def save(self, file: Path) -> None:
        parts = [part for layer in self.layers for part in (layer.weight, layer.bias)]
        parts += [self.last.weight[1], self.last.bias[1:]]
        np.concatenate([part.detach().numpy().ravel() for part in parts]).astype("<f4").tofile(file)


def growth(voice: torch.Tensor, size: int = 15) -> torch.Tensor:
    """How much louder the voice is in the next moments than in the last ones."""
    total = F.pad(torch.cumsum(voice, 1), (1, 0))
    mean = (total[:, size:] - total[:, :-size]) / size
    return mean[:, size:] - mean[:, :-size]


def teach(songs: list[list[dict[str, np.ndarray]]], steps: int = 3000, seed: int = 0) -> LineNet:
    torch.manual_seed(seed)
    chance = np.random.default_rng(seed)
    length, batch, most = 30 * PER_SECOND, 24, 5 * PER_SECOND // 2
    net = LineNet().to(DEVICE)
    optimizer = torch.optim.AdamW(net.parameters(), 3e-3, weight_decay=0.02)
    pace = torch.optim.lr_scheduler.OneCycleLR(optimizer, 8e-3, total_steps=steps)
    lessons = [[song for song, *_ in songs], [edit for _, *others in songs for edit in others]]
    sizes = [np.array([len(song["bands"]) for song in kind], float) for kind in lessons]
    right = torch.exp(-((torch.arange(-most, most + 1, device=DEVICE) / 2.0) ** 2) / 2)

    def piece() -> tuple[np.ndarray, ...]:
        kind = int(chance.random() < 0.4)
        song = lessons[kind][chance.choice(len(lessons[kind]), p=sizes[kind] / sizes[kind].sum())]
        first = int(chance.integers(0, max(1, len(song["bands"]) - length + 1)))
        cut = [song[name][first : first + length] for name in ("bands", "voice", "begins", "counts")]
        cut = [np.pad(part, ((0, length - len(part)),) + ((0, 0),) * (part.ndim - 1)) for part in cut]
        # Another phone, another mixing desk.
        half = cut[0].shape[1] // 2
        tone = np.interp(np.arange(half), [0, half / 2, half], chance.normal(0, 0.25, 3))
        cut[0] = (cut[0] + np.concatenate([tone, tone + chance.normal(0, 0.15)])).astype(np.float32)
        lines = np.zeros(length, np.float32)
        known = song["known"] + chance.normal(0, 0.06, len(song["known"]))
        places = np.round(known * PER_SECOND).astype(int) - first
        lines[places[(places > 40) & (places < length - 40)]] = 1
        return *cut, lines

    for _ in range(steps):
        parts = [torch.from_numpy(np.stack(part)).to(DEVICE) for part in zip(*(piece() for _ in range(batch)))]
        energy, voice, begins, counts, lines = parts
        answer = net(energy.transpose(1, 2))
        heard, odds = torch.sigmoid(answer[:, 0]), answer[:, 1]
        # How loud the voice is, and above all where it grows.
        loss = F.mse_loss(heard, voice) + 3 * F.mse_loss(growth(heard), growth(voice))
        # Whether a line begins.
        weight = torch.tensor(4.0, device=DEVICE)
        each = F.binary_cross_entropy_with_logits(odds, begins, reduction="none", pos_weight=weight)
        loss = loss + 0.25 * (each * counts).sum() / (counts.sum() + 1)
        # What the app does with the answers: of all the places for the lines the right one has to win.
        level = odds - odds.mean(1, keepdim=True)
        places = F.conv1d(F.pad(level, (most, most))[None], lines[:, None], groups=batch)[0]
        enough = lines.sum(1) >= 3
        wrong = -(torch.log_softmax(places, 1) * right / right.sum()).sum(1)
        loss = loss + 0.15 * (wrong * enough).sum() / (enough.sum() + 1)
        optimizer.zero_grad()
        loss.backward()
        nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        optimizer.step()
        pace.step()
    return net.cpu().eval()


@torch.no_grad()
def is_right(net: LineNet, song: dict[str, np.ndarray]) -> bool:
    """Whether the net finds the place of all the lines together among those up to 2.5 seconds away."""
    odds = net(torch.from_numpy(song["bands"]).T[None])[0, 1].numpy()
    odds = np.clip(odds - np.log(np.mean(np.exp(odds))), -3, 3)
    places = np.round(song["known"] * PER_SECOND).astype(int)
    shifts = np.arange(-5 * PER_SECOND // 2, 5 * PER_SECOND // 2 + 1)
    sums = [odds[np.clip(places + shift, 0, len(odds) - 1)].sum() for shift in shifts]
    return abs(shifts[int(np.argmax(sums))]) <= 0.2 * PER_SECOND


def main() -> None:
    folder, out = Path(sys.argv[1]), Path(sys.argv[2])
    songs = look_at(folder)
    print(len(songs), "songs")
    parts = 5
    right = []
    for part in range(parts):
        net = teach([song for number, song in enumerate(songs) if number % parts != part])
        right += [[is_right(net, version) for version in song] for song in songs[part::parts]]
        print(f"part {part + 1} of {parts} is checked", flush=True)
    plain, *others = np.mean(right, 0)
    print("The net finds the place of the words in songs that it has never heard:")
    print(f"{plain:.0%} of them as they are, {np.mean(others):.0%} sped up or slowed down")
    teach(songs).save(out)
    print("Saved to", out, out.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
