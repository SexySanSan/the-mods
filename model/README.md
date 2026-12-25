Speech model that spots the jail phrase, running on the bot itself (no API key).

From k2-fsa/sherpa-onnx, `sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01`
(Apache 2.0), int8 files renamed.

`keywords.txt` is the phrase split into the model's word pieces. To change it:

    echo "MODS PUSH TO TALK JAIL @JAIL" > raw.txt
    sherpa-onnx-cli text2token --tokens tokens.txt --tokens-type bpe \
      --bpe-model bpe.model raw.txt keywords.txt

(`bpe.model` is in the original model download.)
