using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Action_Delay_API_Core.Models.CloudflareAPI.AI;
using Action_Delay_API_Core.Models.Local;
using Microsoft.Extensions.Options;
using NAudio.Wave;
using SkiaSharp;

namespace Action_Delay_API_Core.Jobs.AI
{

    public interface IAIJobConfigs
    {
        AIJobConfig? GetConfig(AIGetModelsResponse.AIGetModelsResponseDTO model);
    }

    /// <summary>
    /// How to call each Workers AI model through the AI Worker (scripts/workers-ai): the input
    /// shape (text / uint8array / raw JSON), the output handling, and the request body.
    /// Lookup order: partner models are skipped (billed per request), then a per-model entry,
    /// then a per-task default. Models with neither are not run.
    ///
    /// Every payload here was checked against the live AI Worker. Two traps:
    /// - The Worker copies the maxTokens header into the body as max_tokens. Some models reject
    ///   unknown properties (flux-1-schnell, CLEF), and the Responses API ignores it (gpt-oss
    ///   needs max_output_tokens), so those set MaxTokens = null.
    /// - Some models answer with a stream (moondream's events, the Stable Diffusion PNGs), which a
    ///   "json" output reports as {} without reading. They use the Worker's default stream path,
    ///   which reads the whole response and fails an empty one.
    /// </summary>
    public class AIJobConfigs : IAIJobConfigs
    {
        private readonly byte[] _sampleImage;
        private readonly byte[] _sampleAudio;
        private readonly Dictionary<string, Func<AIGetModelsResponse.AIGetModelsResponseDTO, AIJobConfig>> _byName;
        private readonly Dictionary<string, Func<AIGetModelsResponse.AIGetModelsResponseDTO, AIJobConfig>> _byTask;

        public AIJobConfigs(IOptions<LocalConfig> config)
        {
            _byName = BuildByName();
            _byTask = BuildByTask();
            if (config.Value.AI == null || config.Value.AI.Enabled == false)
                return;
            _sampleAudio = File.ReadAllBytes(File.Exists("Resources/sampleaudio.wav") ? "Resources/sampleaudio.wav" : "sampleaudio.wav");
            _sampleImage = File.ReadAllBytes(File.Exists("Resources/sampleimage.jpg") ? "Resources/sampleimage.jpg" : "sampleimage.jpg");
        }

        public AIJobConfig? GetConfig(AIGetModelsResponse.AIGetModelsResponseDTO model)
        {
            if (IsPartner(model))
                return null;
            var name = model.Name?.Trim() ?? "";
            if (_byName.TryGetValue(name, out var byName))
                return byName(model);
            if (model.Task?.Name != null && _byTask.TryGetValue(model.Task.Name, out var byTask))
                return byTask(model);
            return null;
        }

        /// <summary>Partner models (Deepgram, Leonardo, FLUX.2, ...) are billed per request, so they are not probed.</summary>
        public static bool IsPartner(AIGetModelsResponse.AIGetModelsResponseDTO model)
        {
            var prop = model.Properties?.FirstOrDefault(p => p.PropertyId == "partner");
            if (prop == null) return false;
            return prop.Value.ValueKind == JsonValueKind.True ||
                   (prop.Value.ValueKind == JsonValueKind.String && bool.TryParse(prop.Value.GetString(), out var partner) && partner);
        }

        private Dictionary<string, Func<AIGetModelsResponse.AIGetModelsResponseDTO, AIJobConfig>> BuildByName()
        {
            var map = new Dictionary<string, Func<AIGetModelsResponse.AIGetModelsResponseDTO, AIJobConfig>>(StringComparer.OrdinalIgnoreCase);

            // Text generation with special inputs

            map["@cf/meta/llama-3.2-11b-vision-instruct"] = m => Raw(m, new
            {
                prompt = GetImageGenText(),
                image = Base64ToUint8Array(GetNewImage()),
            });

            map["@cf/meta/llama-guard-3-8b"] = m => Raw(m, new MessagePrompt
            {
                Messages = [new Message { Role = "user", Content = GetText() }],
            });

            map["@cf/google/gemma-2b-it-lora"] = m =>
            {
                var config = ChatStream(m);
                config.OutputType = "json";
                return config;
            };

            // Responses API: max_tokens is ignored, so without max_output_tokens the answer is unbounded
            // and runs past the 40 s request timeout.
            foreach (var name in new[] { "@cf/openai/gpt-oss-120b", "@cf/openai/gpt-oss-20b" })
            {
                map[name] = m => Raw(m, new ResponseAPIPrompt
                {
                    input = [new Message { Role = "user", Content = GetText() }],
                    modelName = m.Name,
                    MaxOutputTokens = 100,
                }, maxTokens: null);
            }

            // CLEF: an evaluator that answers typed questions about a "state". It rejects max_tokens.
            foreach (var (name, selector) in new[] { ("@cf/cloudflare/clef", "clef"), ("@cf/cloudflare/clef-flash", "clef-flash"), ("@cf/cloudflare/clef-omni", "clef-omni") })
            {
                map[name] = m => Raw(m, new
                {
                    model = selector,
                    state = GetText(),
                    questions = new Dictionary<string, object>
                    {
                        ["computers"] = new { type = "noul", instructions = "Is this text about computers?" },
                    },
                }, maxTokens: null);
            }

            // Speech

            map["@cf/myshell-ai/melotts"] = m => new AIJobConfig
            {
                ModelName = m.Name,
                Input = "text",
                InputField = "prompt",
                OutputType = "JsonCheckFieldStr",
                OutputTypeCheck = "audio",
                ContentStr = GetText(),
            };

            map["@cf/openai/whisper-large-v3-turbo"] = m => new AIJobConfig
            {
                ModelName = m.Name,
                Input = "text",
                InputField = "audio",
                OutputType = "json",
                ContentStr = GetAudioBase64(),
            };

            // Turn detection ("Dumb Pipe" task): base64 audio in, {is_complete, probability} out.
            map["@cf/pipecat-ai/smart-turn-v2"] = m => Raw(m, new { audio = GetAudioBase64() }, maxTokens: null);

            // Images in

            map["@cf/microsoft/resnet-50"] = m => Uint8Array(m, "image", GetNewImage());
            map["@cf/llava-hf/llava-1.5-7b-hf"] = m => Uint8Array(m, "image", GetNewImage());

            // Always answers as an event stream, even when not asked to stream.
            map["@cf/moondream/moondream3.1-9B-A2B"] = m => Raw(m, new
            {
                task = "query",
                image = GetImageDataUri(),
                question = "What's in this image?",
            }, outputType: "stream", maxTokens: null);

            // Text in, label/score out

            map["@cf/huggingface/distilbert-sst-2-int8"] = m => Text(m, "text", GetText());

            map["@cf/baai/bge-reranker-base"] = m => Raw(m, new
            {
                query = "How do computers work?",
                contexts = new[] { new { text = GetText() }, new { text = "Bananas are a good source of potassium." } },
            }, maxTokens: null);

            map["@cf/baai/bge-m3"] = m => Raw(m, new
            {
                contexts = new[] { new { text = GetText() } },
            });

            // Translation

            map["@cf/meta/m2m100-1.2b"] = m => Raw(m, new
            {
                text = GetText(),
                source_lang = "english",
                target_lang = "spanish",
            });

            map["@cf/ai4bharat/indictrans2-en-indic-1B"] = m => Raw(m, new
            {
                text = GetText(),
                target_language = "hin_Deva",
            }, maxTokens: null);

            // Text-to-image. These return a binary PNG stream, which "json" would report as {} without
            // reading it; "stream" reads it and fails an empty image.

            foreach (var name in new[] { "@cf/lykon/dreamshaper-8-lcm", "@cf/bytedance/stable-diffusion-xl-lightning", "@cf/stabilityai/stable-diffusion-xl-base-1.0" })
            {
                map[name] = m =>
                {
                    var config = Text(m, "prompt", GetText());
                    config.OutputType = "stream";
                    return config;
                };
            }

            map["@cf/runwayml/stable-diffusion-v1-5-inpainting"] = m => Raw(m, new
            {
                prompt = GetImageGenText(),
                image = Base64ToUint8Array(GetNewImage()),
                mask = Base64ToUint8Array(GetNewImage()),
            }, outputType: "stream");

            // Rejects max_tokens ("Additional or unevaluated properties").
            map["@cf/black-forest-labs/flux-1-schnell"] = m =>
            {
                var config = Text(m, "prompt", GetText());
                config.OutputType = "JsonCheckFieldStr";
                config.OutputTypeCheck = "image";
                config.MaxTokens = null;
                return config;
            };

            return map;
        }

        private Dictionary<string, Func<AIGetModelsResponse.AIGetModelsResponseDTO, AIJobConfig>> BuildByTask()
        {
            return new Dictionary<string, Func<AIGetModelsResponse.AIGetModelsResponseDTO, AIJobConfig>>(StringComparer.OrdinalIgnoreCase)
            {
                ["Automatic Speech Recognition"] = m => Uint8Array(m, "audio", GetNewAudio()),
                ["Text Embeddings"] = m => Text(m, "text", GetText()),
                ["Text Generation"] = ChatStream,
            };
        }

        /// <summary>The default for chat models: system + user messages, streamed, 100 output tokens.</summary>
        private AIJobConfig ChatStream(AIGetModelsResponse.AIGetModelsResponseDTO model) => new AIJobConfig
        {
            ModelName = model.Name,
            Input = "raw",
            InputField = "n/a",
            OutputType = "buffereventstream",
            ContentStr = JsonSerializer.Serialize(new MessagePrompt
            {
                Messages =
                [
                    new Message { Role = "system", Content = "you are a computer science assistant who likes to ramble" },
                    new Message { Role = "user", Content = GetText() },
                ],
            }),
        };

        private static AIJobConfig Raw(AIGetModelsResponse.AIGetModelsResponseDTO model, object body, string outputType = "json", int? maxTokens = 100) => new AIJobConfig
        {
            ModelName = model.Name,
            Input = "raw",
            InputField = "n/a",
            OutputType = outputType,
            ContentStr = JsonSerializer.Serialize(body),
            MaxTokens = maxTokens,
        };

        private static AIJobConfig Text(AIGetModelsResponse.AIGetModelsResponseDTO model, string field, string text) => new AIJobConfig
        {
            ModelName = model.Name,
            Input = "text",
            InputField = field,
            OutputType = "json",
            ContentStr = text,
        };

        private static AIJobConfig Uint8Array(AIGetModelsResponse.AIGetModelsResponseDTO model, string field, byte[] content) => new AIJobConfig
        {
            ModelName = model.Name,
            Input = "uint8array",
            InputField = field,
            OutputType = "json",
            Content = content,
        };

        /// <summary>The Worker turns a raw-JSON string with this prefix into a Uint8Array.</summary>
        private static string Base64ToUint8Array(byte[] bytes) => $"$base64touint8array:{Convert.ToBase64String(bytes)}";

        public partial class ResponseAPIPrompt
        {
            [JsonPropertyName("input")]
            public Message[] input { get; set; }

            [JsonPropertyName("model")]
            public string modelName { get; set; }

            [JsonPropertyName("max_output_tokens")]
            public int? MaxOutputTokens { get; set; }
        }

        public partial class MessagePrompt
        {
            [JsonPropertyName("messages")]
            public Message[] Messages { get; set; }
        }

        public partial class Message
        {
            [JsonPropertyName("role")]
            public string Role { get; set; }

            [JsonPropertyName("content")]
            public string Content { get; set; }
        }

        public string GetImageGenText()
        {
            return $"Please generate an image with the current timestamp: {DateTime.UtcNow.ToString("G")}";
        }
        public string GetText()
        {
            return $"The current time is {DateTime.UtcNow.ToString("G")}. Please explain in much detail how computers work, or at least a paragraph overview." ;
        }

        public string GetImageDataUri() => $"data:image/jpeg;base64,{Convert.ToBase64String(GetNewImage())}";

        public string GetAudioBase64() => Convert.ToBase64String(GetNewAudio());

        public byte[] GetNewImage()
        {
            using var inputImage = SKBitmap.Decode(_sampleImage); // Load the image

            Random rand = new Random();

            //Iterate over the pixels
            for (int y = 0; y < inputImage.Height; y++)
            {
                for (int x = 0; x < inputImage.Width; x++)
                {
                    // Get the current pixel color
                    var oldColor = inputImage.GetPixel(x, y);

                    // Create noise
                    var noise = new SKColor((byte)rand.Next(256),
                        (byte)rand.Next(256),
                        (byte)rand.Next(256));

                    // Add noise to the old color (with a 5% factor to not distort the image too much)
                    var newColor = new SKColor((byte)(oldColor.Red * 0.95f + noise.Red * 0.05f),
                        (byte)(oldColor.Green * 0.95f + noise.Green * 0.05f),
                        (byte)(oldColor.Blue * 0.95f + noise.Blue * 0.05f));

                    // Set new pixel color to the image
                    inputImage.SetPixel(x, y, newColor);
                }
            }

            using var data = inputImage.Encode(SKEncodedImageFormat.Jpeg, 80);
            return data.ToArray();
        }

        public byte[] GetNewAudio()
        {
            using (WaveStream stream = new RawSourceWaveStream(new MemoryStream(_sampleAudio), new WaveFormat()))
            using (WaveFileReader reader = new WaveFileReader(stream))
            {
                int byteDepth = reader.WaveFormat.BitsPerSample / 8;
                var buffer = new byte[reader.Length];
                int read = reader.Read(buffer, 0, buffer.Length);
                var rnd = new Random();

                for (int i = 0; i < read; i += byteDepth)
                {
                    short amplitude = BitConverter.ToInt16(buffer, i);
                    short noise = (short)rnd.Next(-1, 2);
                    short withNoise = (short)(amplitude + short.MaxValue * 0.01 * noise);

                    byte[] withNoiseBytes = BitConverter.GetBytes(withNoise);

                    // Write the noise-added data back into the buffer
                    for (int b = 0; b < byteDepth; b++)
                    {
                        if ((i + b) < buffer.Length)
                        {
                            buffer[i + b] = withNoiseBytes[b];
                        }
                    }
                }

                using (var ms = new MemoryStream())
                using (WaveFileWriter writer = new WaveFileWriter(ms, reader.WaveFormat))
                {
                    writer.Write(buffer, 0, read);
                    return ms.ToArray();
                }
            }
        }
    }

    public class AIJobConfig
    {
        public string? ContentStr
        {
            set => Content = Encoding.UTF8.GetBytes(value);
        }

        public byte[]? Content { get; set; }

        public string ModelName { get; set; }

        public string Input { get; set; }

        public string InputField { get; set; }

        public string OutputType { get; set; }

        public string OutputTypeCheck { get; set; }

        public int? MaxTokens { get; set; } = 100;


    }


}
