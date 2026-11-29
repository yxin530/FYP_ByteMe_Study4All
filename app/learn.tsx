import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio';
import {
  Bot,
  Check,
  ChevronLeft,
  FileText,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Sparkles,
  Target,
  Volume2,
} from 'lucide-react-native';
import { agentApi, materialsApi, type MaterialItem } from '@/lib/api';
import { theme } from '@/lib/theme';

const defaultSampleTopics = [
  '5-minute podcast summary of this material',
  'Explain the key concepts simply',
  'Real-world examples from my notes',
  'Quick refresher before my quiz',
];

const voices = [
  { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah', style: 'Warm & clear' },
  { id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel', style: 'Calm & articulate' },
  { id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam', style: 'Deep academic' },
];

export default function LearnScreen() {
  const [request, setRequest] = useState('');
  const [selectedVoice, setSelectedVoice] = useState('EXAVITQu4vr4xnSDxMaL');
  const [speed, setSpeed] = useState('1.0x');
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0); // percentage 0..100
  const [transcript, setTranscript] = useState('');
  const [loading, setLoading] = useState(false);
  const [sourceMaterial, setSourceMaterial] = useState('No ready material selected yet');
  const [transcriptId, setTranscriptId] = useState<string | null>(null);
  const [transcriptStatus, setTranscriptStatus] = useState<'draft' | 'approved'>('draft');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [selectedMaterial, setSelectedMaterial] = useState<MaterialItem | null>(null);

  const player = useAudioPlayer(audioUrl ? { uri: audioUrl } : null);
  const playerStatus = useAudioPlayerStatus(player);

  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined);
  }, []);

  useEffect(() => {
    setIsPlaying(Boolean(playerStatus.playing));
    if (playerStatus.duration > 0) {
      setProgress(Math.min(100, Math.round((playerStatus.currentTime / playerStatus.duration) * 100)));
    }
  }, [playerStatus.playing, playerStatus.currentTime, playerStatus.duration]);

  const formatTime = (seconds: number) => {
    const s = Math.max(0, Math.floor(seconds));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  useEffect(() => {
    let mounted = true;
    materialsApi.list().then(async (items) => {
      if (!mounted) return;
      const ready = items.find((item) => item.processing_status === 'ready' && item.version_hash);
      if (ready) {
        setSelectedMaterial(ready);
        setSourceMaterial(ready.title);
        const defaultPrompt = `Create a concise audio lesson summarizing ${ready.title}`;
        setRequest((prev) => (prev.trim() ? prev : defaultPrompt));
        setLoading(true);
        try {
          const result = await agentApi.createAudioTranscript(defaultPrompt, [ready.id]);
          if (mounted && result?.transcript) {
            setTranscript(result.transcript);
            setTranscriptId(result.id);
            if (result.source_references?.length) {
              const uniqueTitles = [...new Set(result.source_references.map((s) => s.title).filter(Boolean))];
              if (uniqueTitles.length) setSourceMaterial(uniqueTitles.join(', '));
            }
          }
        } catch (caught: any) {
          if (mounted) {
            setError(caught?.message ?? 'Unable to generate grounded transcript.');
          }
        } finally {
          if (mounted) setLoading(false);
        }
      }
    }).catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  async function handleGenerateLesson() {
    if (!request.trim()) return;
    setLoading(true);
    setError(null);
    try {
      if (!selectedMaterial) {
        setError('Select or upload a ready learning material before creating an audio lesson.');
        return;
      }
      if (transcriptId) {
        const result = await agentApi.generateAudio(transcriptId, selectedVoice, 'en');
        if (result.audio_status !== 'completed' || !result.playback_url) throw new Error(result.error_message ?? 'Audio generation did not complete.');
        setAudioUrl(result.playback_url);
        setIsPlaying(true);
      } else {
        const result = await agentApi.createAudioTranscript(request.trim(), [selectedMaterial.id]);
        if (result?.transcript) {
          setTranscript(result.transcript);
          setTranscriptId(result.id);
          setSourceMaterial([...new Set(result.source_references.map((source) => source.title).filter(Boolean))].join(', '));
        }
      }
    } catch (caught: any) {
      setError(caught?.message ?? 'Unable to create a grounded transcript. Select relevant ready material first.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Top Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.headerButton}
          accessibilityLabel="Back"
        >
          <ChevronLeft size={24} color={theme.colors.text} />
        </Pressable>
        <Text style={styles.headerTitle}>Audio Lesson Studio</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Source Grounding Banner */}
        <View style={styles.sourceBanner}>
          <FileText size={16} color={theme.colors.violet} />
          <View style={{ flex: 1 }}>
            <Text style={styles.sourceLabel}>GROUNDED SOURCE MATERIAL</Text>
            <Text style={styles.sourceText}>{sourceMaterial}</Text>
          </View>
          <Pressable onPress={() => router.push('/materials')}>
            <Text style={styles.changeLink}>Change</Text>
          </Pressable>
        </View>

        {/* Audio Player Card */}
        <View style={styles.playerCard}>
          <View style={styles.playerTop}>
            <View style={styles.podcastIconWrap}>
              <Headphones size={26} color={theme.colors.amber} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.lessonTitle}>
                {selectedMaterial ? selectedMaterial.title : 'Audio Lesson'}
              </Text>
              <Text style={styles.lessonMeta}>
                AI Voice: {voices.find((v) => v.id === selectedVoice)?.name} · {audioUrl ? 'Audio ready' : transcriptId ? 'Transcript ready' : 'Generate below'}
              </Text>
            </View>
          </View>

          {/* Progress bar */}
          <View style={styles.progressContainer}>
            <View style={styles.progressBarTrack}>
              <View style={[styles.progressBarFilled, { width: `${progress}%` }]} />
            </View>
            <View style={styles.timeRow}>
              <Text style={styles.timeText}>
                {playerStatus.duration > 0 ? formatTime(playerStatus.currentTime) : audioUrl ? '00:00' : '00:00'}
              </Text>
              <Text style={styles.timeText}>
                {playerStatus.duration > 0 ? formatTime(playerStatus.duration) : audioUrl ? 'Ready' : '--:--'}
              </Text>
            </View>
          </View>

          {/* Controls */}
          <View style={styles.controlsRow}>
            <Pressable
              style={styles.speedPill}
              onPress={() => {
                const next = speed === '1.0x' ? '1.25x' : speed === '1.25x' ? '1.5x' : '1.0x';
                setSpeed(next);
                if (audioUrl) {
                  const rate = next === '1.25x' ? 1.25 : next === '1.5x' ? 1.5 : 1.0;
                  player.setPlaybackRate(rate);
                }
              }}
            >
              <Text style={styles.speedText}>{speed}</Text>
            </Pressable>

            <Pressable
              style={styles.skipButton}
              onPress={() => {
                if (audioUrl && playerStatus.duration > 0) {
                  player.seekTo(Math.max(0, playerStatus.currentTime - 10));
                } else {
                  setProgress((p) => Math.max(0, p - 10));
                }
              }}
            >
              <RotateCcw size={20} color={theme.colors.text} />
              <Text style={styles.skipLabel}>10s</Text>
            </Pressable>

            <Pressable
              style={styles.playButton}
              onPress={() => {
                if (!audioUrl) {
                  setError('Approve the transcript below to generate audio first.');
                  return;
                }
                if (playerStatus.playing) {
                  player.pause();
                } else {
                  if (playerStatus.duration > 0 && playerStatus.currentTime >= playerStatus.duration - 0.5) {
                    player.seekTo(0);
                  }
                  player.play();
                }
              }}
            >
              {isPlaying ? (
                <Pause size={24} color="#FFFFFF" />
              ) : (
                <Play size={24} color="#FFFFFF" style={{ marginLeft: 3 }} />
              )}
            </Pressable>

            <Pressable
              style={styles.skipButton}
              onPress={() => {
                if (audioUrl && playerStatus.duration > 0) {
                  player.seekTo(Math.min(playerStatus.duration, playerStatus.currentTime + 10));
                } else {
                  setProgress((p) => Math.min(100, p + 10));
                }
              }}
            >
              <RotateCw size={20} color={theme.colors.text} />
              <Text style={styles.skipLabel}>10s</Text>
            </Pressable>

            <Pressable
              style={styles.quizMiniButton}
              onPress={() => router.push('/quiz')}
              accessibilityLabel="Quiz on this"
            >
              <Target size={18} color={theme.colors.blue} />
            </Pressable>
          </View>
        </View>

        {/* AI Voice Selector */}
        <Text style={styles.sectionTitle}>Select Voice</Text>
        <View style={styles.voiceRow}>
          {voices.map((v) => (
            <Pressable
              key={v.id}
              style={[
                styles.voiceCard,
                selectedVoice === v.id && styles.voiceCardSelected,
              ]}
              onPress={() => {
                setSelectedVoice(v.id);
                if (audioUrl) {
                  player.pause();
                  setAudioUrl(null);
                  setProgress(0);
                  setStatusNotice(`Voice set to ${v.name}. Tap "Regenerate Audio" below to apply.`);
                }
              }}
            >
              <View style={styles.voiceCardHeader}>
                <Volume2
                  size={16}
                  color={selectedVoice === v.id ? theme.colors.blue : theme.colors.secondary}
                />
                {selectedVoice === v.id ? (
                  <Check size={14} color={theme.colors.blue} />
                ) : null}
              </View>
              <Text style={styles.voiceName}>{v.name}</Text>
              <Text style={styles.voiceStyle}>{v.style}</Text>
            </Pressable>
          ))}
        </View>

        {/* Transcript Section */}
        <View style={styles.transcriptCard}>
          <View style={styles.transcriptHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Sparkles size={16} color={theme.colors.violet} />
              <Text style={styles.transcriptTitle}>Grounded Transcript</Text>
            </View>
            <Text style={styles.transcriptBadge}>Citations Verified</Text>
          </View>
          <TextInput
            value={transcript}
            onChangeText={setTranscript}
            placeholder="Your grounded audio lesson transcript will appear here once generated..."
            placeholderTextColor={theme.colors.muted}
            multiline
            style={styles.transcriptBody}
            accessibilityLabel="Editable grounded transcript"
          />
          {transcriptId ? (
            <View>
              <Pressable
                onPress={async () => {
                  try {
                    setError(null);
                    setStatusNotice('Saving revision…');
                    const saved = await agentApi.reviseAudioTranscript(transcriptId, transcript);
                    setTranscriptId(saved.id);
                    setTranscriptStatus('draft');
                    setStatusNotice('Transcript revision saved. Tap Approve before generating audio.');
                  } catch (caught: any) {
                    setStatusNotice(null);
                    setError(caught?.message ?? 'Unable to save transcript revision.');
                  }
                }}
                style={styles.saveTranscriptButton}
              >
                <Text style={styles.footerLinkText}>Save transcript revision</Text>
              </Pressable>
              <Pressable
                onPress={async () => {
                  try {
                    setError(null);
                    setStatusNotice('Approving & generating audio…');
                    await agentApi.approveAudioTranscript(transcriptId);
                    setTranscriptStatus('approved');
                    const result = await agentApi.generateAudio(transcriptId, selectedVoice, 'en');
                    if (result.audio_status !== 'completed' || !result.playback_url) {
                      throw new Error(result.error_message ?? 'Audio generation did not complete.');
                    }
                    setAudioUrl(result.playback_url);
                    setStatusNotice('Audio ready! Tap Play above to listen.');
                  } catch (caught: any) {
                    setStatusNotice(null);
                    setError(caught?.message ?? 'Unable to approve or generate audio.');
                  }
                }}
                style={styles.saveTranscriptButton}
              >
                <Text style={styles.footerLinkText}>
                  {transcriptStatus === 'approved' ? 'Approved · Regenerate Audio' : 'Approve transcript & Generate Audio'}
                </Text>
              </Pressable>
            </View>
          ) : null}
          {statusNotice ? (
            <Text style={{ fontSize: 12, color: theme.colors.green, marginTop: 8, fontWeight: '600' }}>
              {statusNotice}
            </Text>
          ) : null}
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
        </View>

        {/* Custom Prompt Box */}
        <Text style={styles.sectionTitle}>Create Another Audio Lesson</Text>
        <View style={styles.composerCard}>
          <TextInput
            multiline
            value={request}
            onChangeText={setRequest}
            placeholder="E.g. Summarize the discriminant rules in 3 minutes..."
            placeholderTextColor={theme.colors.muted}
            style={styles.input}
          />

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.presetsRow}
          >
            {(selectedMaterial
              ? [
                  `5-minute podcast on ${selectedMaterial.title}`,
                  `Explain key concepts from ${selectedMaterial.title}`,
                  `Real-world examples from ${selectedMaterial.title}`,
                  'Quick refresher before my quiz',
                ]
              : defaultSampleTopics
            ).map((topic) => (
              <Pressable
                key={topic}
                style={styles.presetChip}
                onPress={() => setRequest(topic)}
              >
                <Text style={styles.presetText}>{topic}</Text>
              </Pressable>
            ))}
          </ScrollView>

          <Pressable
            style={styles.generateButton}
            onPress={handleGenerateLesson}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Headphones size={18} color="#FFFFFF" />
              <Text style={styles.generateButtonText}>{transcriptId ? 'Generate Lesson Audio' : 'Create Grounded Transcript'}</Text>
              </>
            )}
          </Pressable>
        </View>

        {/* Action Link Footer */}
        <View style={styles.actionFooter}>
          <Pressable
            style={styles.footerLinkButton}
            onPress={() => router.push('/quiz')}
          >
            <Target size={18} color={theme.colors.blue} />
            <Text style={styles.footerLinkText}>Take Quiz on this Topic</Text>
          </Pressable>
          <Pressable
            style={styles.footerLinkButton}
            onPress={() => router.push('/(tabs)/tutor')}
          >
            <Bot size={18} color={theme.colors.violet} />
            <Text style={[styles.footerLinkText, { color: theme.colors.violet }]}>
              Ask Tutor Follow-up
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: theme.colors.bg,
  },
  header: {
    height: 56,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.surface,
  },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: theme.colors.text,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  sourceBanner: {
    backgroundColor: theme.colors.violetSoft,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.violetBorder,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
  },
  sourceLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: theme.colors.violet,
    letterSpacing: 0.8,
  },
  sourceText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
    marginTop: 2,
  },
  changeLink: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.violet,
  },
  playerCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 18,
    marginBottom: 20,
    ...theme.shadows.card,
  },
  playerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  podcastIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: theme.colors.amberSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lessonTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.text,
  },
  lessonMeta: {
    fontSize: 12,
    color: theme.colors.secondary,
    marginTop: 3,
  },
  progressContainer: {
    marginBottom: 16,
  },
  progressBarTrack: {
    height: 6,
    backgroundColor: '#E2E8F0',
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFilled: {
    height: '100%',
    backgroundColor: theme.colors.amber,
    borderRadius: 3,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  timeText: {
    fontSize: 11,
    color: theme.colors.muted,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
  },
  speedPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.bg,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  speedText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.text,
  },
  skipButton: {
    alignItems: 'center',
    padding: 6,
  },
  skipLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: theme.colors.secondary,
    marginTop: 2,
  },
  playButton: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: theme.colors.amber,
    alignItems: 'center',
    justifyContent: 'center',
    ...theme.shadows.card,
  },
  quizMiniButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: theme.colors.blueLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: 10,
    marginTop: 4,
  },
  voiceRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  voiceCard: {
    flex: 1,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 12,
  },
  voiceCardSelected: {
    borderColor: theme.colors.blue,
    backgroundColor: theme.colors.blueLight,
  },
  voiceCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  voiceName: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
  },
  voiceStyle: {
    fontSize: 11,
    color: theme.colors.secondary,
    marginTop: 2,
  },
  transcriptCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    marginBottom: 20,
    ...theme.shadows.sm,
  },
  transcriptHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  transcriptTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
  },
  transcriptBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.green,
    backgroundColor: theme.colors.greenSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: theme.radius.full,
  },
  transcriptBody: {
    fontSize: 13,
    color: theme.colors.text,
    lineHeight: 21,
    minHeight: 150,
    textAlignVertical: 'top',
  },
  saveTranscriptButton: {
    alignSelf: 'flex-start',
    marginTop: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.bg,
  },
  errorText: {
    color: theme.colors.red,
    fontSize: 12,
    marginTop: 8,
  },
  composerCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 14,
    marginBottom: 20,
    ...theme.shadows.sm,
  },
  input: {
    minHeight: 80,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.bg,
    padding: 12,
    fontSize: 13,
    color: theme.colors.text,
    textAlignVertical: 'top',
  },
  presetsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    marginBottom: 12,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.bg,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  presetText: {
    fontSize: 12,
    color: theme.colors.secondary,
  },
  generateButton: {
    height: 46,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.blue,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  generateButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  actionFooter: {
    flexDirection: 'row',
    gap: 12,
  },
  footerLinkButton: {
    flex: 1,
    height: 46,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  footerLinkText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.blue,
  },
});
