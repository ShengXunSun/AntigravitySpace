# Character voice references for Irodori-TTS v5

Irodori-TTS v5 clones speakers directly from short `.wav` recordings and does not load GPT-SoVITS `.ckpt` or `.pth` checkpoints. With `speech.cpp`, each emotion group is pre-encoded once on CPU (99 dB SNR against the official DACVAE encoder, normalized to `-16` LUFS) into a compact `.voice.gguf` file so startup stays fast.

Both `.wav` and `.gguf` files are ignored by Git and blocked by `scripts/secret-scan.mjs`.

## Summary

- 15 of 16 roster characters have local 48 kHz mono 16-bit PCM source audio (`参考音频.zip` for the original 13 idols, plus curated `reference/` and `showcase_reference/audio/` WAV folders for `nasr` and `krnh`).
- 70 pre-encoded `.voice.gguf` presets (447 distinct clips, 7.65 MiB total) cover 11 idols with 5 presets each, 3 idols (`shro`, `hmsz`, `krnh`) with 4 presets each, and 1 character (`nasr`) with 3 presets.
- Folders flagged with quality warnings (`不太好`, `不太行`, `不行`, `有点烂`, `不对`, `电音`, `怒音`) are skipped automatically, and no clip is reused across two presets for the same character.
- When a character lacks an emotion suffix (for example `hiro_excited`, `misuzu_excited`, `asari_happy`, `asari_gentle`, or `rinha_happy`), `resolveVoiceVariant` in `shared/src/idols.ts` falls back to the nearest loaded preset (`happy`/`excited`, `gentle`/`soft`, then the base voice). Selecting a base voice name in **Tweaks** (`Voice` tab) enables automatic emotion routing. Selecting a specific suffixed preset pins that preset.
- 1 roster character has no local source audio and stays silent by default (`voiceId: null`, stored `voice: ""`): `hkne` (Hiwatari Kanae). Drop a custom `.voice.gguf` into `resources\speech-cpp\voices\` and restart the voice engine, or pick a manual override in **Tweaks** (`Voice` tab).

## Pre-encoded voice presets (70 files, 7.65 MiB)

| Idol | Name | Voice ID | Source folders in `参考音频.zip` | Clips | Total length | Pre-encoded file |
| --- | --- | --- | --- | ---: | ---: | --- |
| `fktn` | Fujita Kotone | `kotone` | `无特殊感情` | 8 | 44.3 s | `kotone.voice.gguf` (139.8 KB) |
| `fktn` | Fujita Kotone | `kotone_happy` | `轻快`, `欣喜` | 6 | 36.4 s | `kotone_happy.voice.gguf` (114.8 KB) |
| `fktn` | Fujita Kotone | `kotone_excited` | `欣喜+激动` | 6 | 38.1 s | `kotone_excited.voice.gguf` (120.0 KB) |
| `fktn` | Fujita Kotone | `kotone_gentle` | `认真+倾诉` | 6 | 32.7 s | `kotone_gentle.voice.gguf` (103.4 KB) |
| `fktn` | Fujita Kotone | `kotone_soft` | `迟疑` | 7 | 43.7 s | `kotone_soft.voice.gguf` (137.3 KB) |
| `amao` | Arimura Mao | `mao` | `无特殊感情` | 8 | 37.4 s | `mao.voice.gguf` (118.2 KB) |
| `amao` | Arimura Mao | `mao_happy` | `欣喜`, `轻快` | 7 | 37.1 s | `mao_happy.voice.gguf` (117.2 KB) |
| `amao` | Arimura Mao | `mao_excited` | `自信`, `决心`, `焦急+激动` | 8 | 39.4 s | `mao_excited.voice.gguf` (124.3 KB) |
| `amao` | Arimura Mao | `mao_gentle` | `疑惑`, `别扭+平淡`, `别扭+害羞` | 6 | 33.8 s | `mao_gentle.voice.gguf` (106.4 KB) |
| `amao` | Arimura Mao | `mao_soft` | `弱气`, `退缩` | 6 | 36.1 s | `mao_soft.voice.gguf` (114.0 KB) |
| `ttmr` | Tsukimura Temari | `temari` | `无特殊感情`, `平淡` | 9 | 44.9 s | `temari.voice.gguf` (141.6 KB) |
| `ttmr` | Tsukimura Temari | `temari_happy` | `欣喜+期待`, `欣喜+怀念`, `自信` | 7 | 40.6 s | `temari_happy.voice.gguf` (128.1 KB) |
| `ttmr` | Tsukimura Temari | `temari_excited` | `欣喜+激动` | 5 | 28.4 s | `temari_excited.voice.gguf` (89.7 KB) |
| `ttmr` | Tsukimura Temari | `temari_gentle` | `别扭+不好意思`, `害羞+迟疑`, `胆怯+迟疑` | 5 | 31.1 s | `temari_gentle.voice.gguf` (98.2 KB) |
| `ttmr` | Tsukimura Temari | `temari_soft` | `弱气`, `委屈` | 6 | 39.8 s | `temari_soft.voice.gguf` (125.4 KB) |
| `kcna` | Kuramoto China | `china` | `无特殊感情` | 6 | 33.7 s | `china.voice.gguf` (106.0 KB) |
| `kcna` | Kuramoto China | `china_happy` | `欣喜`, `干劲+激动` | 8 | 36.3 s | `china_happy.voice.gguf` (114.6 KB) |
| `kcna` | Kuramoto China | `china_excited` | `欣喜+激动` | 6 | 35.8 s | `china_excited.voice.gguf` (112.8 KB) |
| `kcna` | Kuramoto China | `china_gentle` | `认真`, `疑惑` | 6 | 36.6 s | `china_gentle.voice.gguf` (115.3 KB) |
| `kcna` | Kuramoto China | `china_soft` | `委屈`, `惶恐` | 7 | 45.7 s | `china_soft.voice.gguf` (144.1 KB) |
| `shro` | Shinosawa Hiro | `hiro` | `无特殊感情` | 8 | 47.6 s | `hiro.voice.gguf` (149.8 KB) |
| `shro` | Shinosawa Hiro | `hiro_happy` | `欣喜` | 5 | 23.2 s | `hiro_happy.voice.gguf` (73.4 KB) |
| `shro` | Shinosawa Hiro | `hiro_gentle` | `おぉ…`, `害羞` | 4 | 24.6 s | `hiro_gentle.voice.gguf` (77.9 KB) |
| `shro` | Shinosawa Hiro | `hiro_soft` | `快鼠了`, `沮丧` | 3 | 17.5 s | `hiro_soft.voice.gguf` (55.3 KB) |
| `hski` | Hanami Saki | `saki` | `无特殊感情` | 5 | 23.5 s | `saki.voice.gguf` (74.3 KB) |
| `hski` | Hanami Saki | `saki_happy` | `欣喜` | 5 | 27.6 s | `saki_happy.voice.gguf` (87.3 KB) |
| `hski` | Hanami Saki | `saki_excited` | `自信`, `认真+决心` | 9 | 45.7 s | `saki_excited.voice.gguf` (144.2 KB) |
| `hski` | Hanami Saki | `saki_gentle` | `疑惑`, `害羞` | 4 | 25.2 s | `saki_gentle.voice.gguf` (79.7 KB) |
| `hski` | Hanami Saki | `saki_soft` | `迟疑`, `弱气` | 6 | 29.0 s | `saki_soft.voice.gguf` (91.5 KB) |
| `hume` | Hanami Ume | `ume` | `无特殊感情` | 7 | 32.8 s | `ume.voice.gguf` (103.7 KB) |
| `hume` | Hanami Ume | `ume_happy` | `欣喜`, `调笑` | 5 | 31.0 s | `ume_happy.voice.gguf` (97.8 KB) |
| `hume` | Hanami Ume | `ume_excited` | `活力`, `激动` | 10 | 47.3 s | `ume_excited.voice.gguf` (149.1 KB) |
| `hume` | Hanami Ume | `ume_gentle` | `认真+平静`, `思考` | 6 | 33.6 s | `ume_gentle.voice.gguf` (106.0 KB) |
| `hume` | Hanami Ume | `ume_soft` | `委屈`, `沮丧`, `别扭+害羞`, `慌张+撒娇` | 4 | 25.4 s | `ume_soft.voice.gguf` (80.2 KB) |
| `hrnm` | Himesaki Rinami | `rinami` | `无特殊感情` | 6 | 30.5 s | `rinami.voice.gguf` (96.4 KB) |
| `hrnm` | Himesaki Rinami | `rinami_happy` | `欣喜`, `自信` | 6 | 27.2 s | `rinami_happy.voice.gguf` (85.9 KB) |
| `hrnm` | Himesaki Rinami | `rinami_excited` | `欣喜+激动`, `欣喜+惊讶`, `惊讶` | 3 | 16.6 s | `rinami_excited.voice.gguf` (52.7 KB) |
| `hrnm` | Himesaki Rinami | `rinami_gentle` | `温柔`, `思考+自言自语` | 7 | 44.6 s | `rinami_gentle.voice.gguf` (140.3 KB) |
| `hrnm` | Himesaki Rinami | `rinami_soft` | `不好意思+沮丧`, `别扭+退缩` | 8 | 47.9 s | `rinami_soft.voice.gguf` (150.8 KB) |
| `ssmk` | Shiun Sumika | `sumika` | `无特殊感情` | 9 | 41.7 s | `sumika.voice.gguf` (131.4 KB) |
| `ssmk` | Shiun Sumika | `sumika_happy` | `欣喜`, `调笑` | 8 | 42.6 s | `sumika_happy.voice.gguf` (134.3 KB) |
| `ssmk` | Shiun Sumika | `sumika_excited` | `欣喜+激动`, `惊讶`, `吐槽` | 9 | 43.6 s | `sumika_excited.voice.gguf` (137.7 KB) |
| `ssmk` | Shiun Sumika | `sumika_gentle` | `认真`, `思考` | 6 | 38.3 s | `sumika_gentle.voice.gguf` (120.8 KB) |
| `ssmk` | Shiun Sumika | `sumika_soft` | `弱气`, `退缩` | 8 | 44.4 s | `sumika_soft.voice.gguf` (139.7 KB) |
| `kllj` | Katsuragi Lilja | `lilja` | `无特殊感情` | 7 | 40.8 s | `lilja.voice.gguf` (128.4 KB) |
| `kllj` | Katsuragi Lilja | `lilja_happy` | `欣喜` | 7 | 42.3 s | `lilja_happy.voice.gguf` (133.6 KB) |
| `kllj` | Katsuragi Lilja | `lilja_excited` | `欣喜+激动`, `决心+自信` | 8 | 45.3 s | `lilja_excited.voice.gguf` (142.7 KB) |
| `kllj` | Katsuragi Lilja | `lilja_gentle` | `认真`, `害羞` | 7 | 45.7 s | `lilja_gentle.voice.gguf` (143.8 KB) |
| `kllj` | Katsuragi Lilja | `lilja_soft` | `弱气`, `沮丧` | 8 | 46.4 s | `lilja_soft.voice.gguf` (146.1 KB) |
| `jsna` | Juo Sena | `sena` | `无特殊感情` | 5 | 26.6 s | `sena.voice.gguf` (84.0 KB) |
| `jsna` | Juo Sena | `sena_happy` | `欣喜`, `轻快` | 6 | 35.7 s | `sena_happy.voice.gguf` (112.7 KB) |
| `jsna` | Juo Sena | `sena_excited` | `欣喜+激动`, `自信+激动`, `自信` | 9 | 42.3 s | `sena_excited.voice.gguf` (133.4 KB) |
| `jsna` | Juo Sena | `sena_gentle` | `认真`, `感慨` | 8 | 43.8 s | `sena_gentle.voice.gguf` (137.8 KB) |
| `jsna` | Juo Sena | `sena_soft` | `别扭+害羞`, `害羞`, `别扭+退缩` | 8 | 44.9 s | `sena_soft.voice.gguf` (141.4 KB) |
| `hmsz` | Hataya Misuzu | `misuzu` | `无特殊感情` | 4 | 29.4 s | `misuzu.voice.gguf` (92.8 KB) |
| `hmsz` | Hataya Misuzu | `misuzu_happy` | `欣喜` | 6 | 44.9 s | `misuzu_happy.voice.gguf` (141.3 KB) |
| `hmsz` | Hataya Misuzu | `misuzu_gentle` | `疑惑`, `迟疑` | 5 | 26.8 s | `misuzu_gentle.voice.gguf` (84.5 KB) |
| `hmsz` | Hataya Misuzu | `misuzu_soft` | `委屈`, `别扭`, `惊讶+担心` | 7 | 45.6 s | `misuzu_soft.voice.gguf` (143.8 KB) |
| `atbm` | Amaya Tsubame | `tsubame` | `无特殊感情` | 8 | 47.9 s | `tsubame.voice.gguf` (150.8 KB) |
| `atbm` | Amaya Tsubame | `tsubame_happy` | `欣喜`, `自信` | 5 | 30.6 s | `tsubame_happy.voice.gguf` (96.5 KB) |
| `atbm` | Amaya Tsubame | `tsubame_excited` | `激动`, `傲慢` | 4 | 24.4 s | `tsubame_excited.voice.gguf` (77.2 KB) |
| `atbm` | Amaya Tsubame | `tsubame_gentle` | `认真`, `思考` | 8 | 47.8 s | `tsubame_gentle.voice.gguf` (150.4 KB) |
| `atbm` | Amaya Tsubame | `tsubame_soft` | `弱气`, `别扭+害羞`, `迟疑` | 6 | 33.7 s | `tsubame_soft.voice.gguf` (106.3 KB) |
| `nasr` | Neo Asari | `asari` | `reference/` (`reference_01`–`09`) | 9 | 34.9 s | `asari.voice.gguf` (110.2 KB) |
| `nasr` | Neo Asari | `asari_soft` | `showcase_reference/audio/` (`ref_10`–`11`) | 2 | 12.2 s | `asari_soft.voice.gguf` (39.0 KB) |
| `nasr` | Neo Asari | `asari_excited` | `showcase_reference/audio/` (`ref_12`–`17`) | 6 | 30.0 s | `asari_excited.voice.gguf` (94.8 KB) |
| `krnh` | Kaya Rinha | `rinha` | `reference/` (`reference_01`–`07`) | 7 | 31.0 s | `rinha.voice.gguf` (97.9 KB) |
| `krnh` | Kaya Rinha | `rinha_gentle` | `showcase_reference/audio/` (`ref_08`–`11`) | 4 | 21.3 s | `rinha_gentle.voice.gguf` (67.5 KB) |
| `krnh` | Kaya Rinha | `rinha_soft` | `showcase_reference/audio/` (`ref_12`–`14`) | 3 | 16.8 s | `rinha_soft.voice.gguf` (53.4 KB) |
| `krnh` | Kaya Rinha | `rinha_excited` | `showcase_reference/audio/` (`ref_15`–`19`, `21`) | 6 | 29.1 s | `rinha_excited.voice.gguf` (91.9 KB) |

## Batch re-encoding with `scripts/encode-idol-voices.mjs`

The script skips existing `.voice.gguf` files larger than 1 KB unless `--force` is passed, stages clips under ASCII filenames on `D:\` to avoid Windows code-page issues, and deletes its temporary extraction directory when done.

```powershell
node scripts/encode-idol-voices.mjs `
  --source "<path-to-VoiceModels>" `
  --speech ".\resources\speech-cpp\speech.exe" `
  --model ".\resources\speech-cpp\models\Irodori-TTS-1.3B-v5-F16.gguf" `
  --out ".\resources\speech-cpp\voices"
```

Useful flags include `--only hski,ttmr` to encode specific characters, `--threads 16` to tune CPU thread count, and `--force` to overwrite existing presets.

## Encoding a single custom `.voice.gguf`

```powershell
& .\speech.exe voice .\models\Irodori-TTS-1.3B-v5-F16.gguf clip1.wav clip2.wav .\voices\custom.voice.gguf --device cpu
```

Place the output `.voice.gguf` in `resources\speech-cpp\voices\` and restart the voice engine from **Tweaks** (`Voice` tab).
