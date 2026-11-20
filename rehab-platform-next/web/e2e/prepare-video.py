"""Build Chromium fake camera fixtures from the official MediaPipe examples."""

from argparse import ArgumentParser
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from urllib.request import urlopen

from PIL import Image, ImageOps


SOURCE = 'https://storage.googleapis.com/mediapipe-assets/pose.jpg'
SOURCE_SHA256 = 'c8a830ed683c0276d713dd5aeda28f415f10cd6291972084a40d0d8b934ed62b'
WIDTH, HEIGHT, FPS = 640, 480, 15
FIXTURE = Path(__file__).resolve().parent / '.fixtures' / 'pose.y4m'
HAND_SOURCE = 'https://storage.googleapis.com/mediapipe-tasks/hand_landmarker/woman_hands.jpg'
HAND_SHA256 = '70cbeb38e198c9862202e0979c21a99b40ca980d3e7b250176c85b1636a40f12'


def main(hand=False):
    fixture = FIXTURE.with_name('hand.y4m') if hand else FIXTURE
    image_file = fixture.with_name('woman-hands.jpg') if hand else None
    if image_file and image_file.exists():
        jpeg = image_file.read_bytes()
    else:
        with urlopen(HAND_SOURCE if hand else SOURCE, timeout=30) as response:
            jpeg = response.read(1024 * 1024)
    if sha256(jpeg).hexdigest() != (HAND_SHA256 if hand else SOURCE_SHA256):
        raise RuntimeError('The MediaPipe example differs from the documented fixture')

    portrait = Image.open(BytesIO(jpeg)).convert('RGB')
    if hand:
        portrait = portrait.crop((160, 270, 520, 475))
    frame = ImageOps.pad(portrait, (WIDTH, HEIGHT), color=(230, 230, 230))
    luma, chroma_u, chroma_v = frame.convert('YCbCr').split()
    chroma_size = (WIDTH // 2, HEIGHT // 2)
    pixels = (luma.tobytes() + chroma_u.resize(chroma_size).tobytes()
              + chroma_v.resize(chroma_size).tobytes())

    fixture.parent.mkdir(parents=True, exist_ok=True)
    temporary = fixture.with_suffix('.tmp')
    with temporary.open('wb') as file:
        file.write(f'YUV4MPEG2 W{WIDTH} H{HEIGHT} F{FPS}:1 Ip A1:1 C420\n'.encode('ascii'))
        for _ in range(FPS):
            file.write(b'FRAME\n')
            file.write(pixels)
    temporary.replace(fixture)
    print(fixture)


if __name__ == '__main__':
    parser = ArgumentParser()
    parser.add_argument('--hand', action='store_true')
    main(parser.parse_args().hand)
