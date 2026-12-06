import { useEffect, useState } from 'react';
import { sendMessage, type VocabularyProfileResponse } from '@/shared/messages';
import {
  createAssessment,
  emptyVocabularyProfile,
  makeAssessmentRound,
  scoreAssessmentRound,
  type AssessmentState,
  type FamiliarityRating,
  type VocabularyProfile
} from './assessment';

export function AssessmentPanel() {
  const [profile, setProfile] = useState<VocabularyProfile>(emptyVocabularyProfile());
  const [state, setState] = useState<AssessmentState | null>(null);
  const [ratings, setRatings] = useState<Record<string, FamiliarityRating>>({});

  useEffect(() => {
    sendMessage<VocabularyProfileResponse>({ type: 'GET_VOCABULARY_PROFILE' })
      .then(result => setProfile(result.profile));
  }, []);

  function start() {
    setRatings({});
    setState(makeAssessmentRound(createAssessment()));
  }

  function choose(word: string, rating: FamiliarityRating) {
    setRatings(previous => ({ ...previous, [word]: rating }));
  }

  async function submit() {
    if (!state || state.round.some(item => !ratings[item.word])) return;

    const result = scoreAssessmentRound(state, ratings);
    setRatings({});

    if (result.profile) {
      const saved = await sendMessage<VocabularyProfileResponse>({
        type: 'SET_VOCABULARY_PROFILE',
        payload: { profile: result.profile }
      });
      setProfile(saved.profile);
      setState(null);
      return;
    }

    setState(makeAssessmentRound(result.state));
  }

  if (!state) {
    return <section className="assessmentPanel">
      <h2>词汇熟悉度测试</h2>
      <p>
        用少量分层高频词估计你的熟悉范围。完成后，字幕里频率档位高于阈值的词会以浅蓝虚线提示为“可能不认识”。
        右键人工标记始终优先于自动判断。
      </p>
      <div className="assessmentResult">
        <strong>{profile.label}</strong>
        {profile.status === 'complete' && (
          <span> · 已完成 {profile.roundsCompleted} 轮</span>
        )}
      </div>
      <button className="primary" onClick={start}>
        {profile.status === 'complete' ? '重新测试' : '开始测试'}
      </button>
      <p className="note">
        这是频率阈值估计，不是精确词汇量考试。测试最多 5 轮，每轮 5 个词。
      </p>
    </section>;
  }

  const answered = state.round.filter(item => ratings[item.word]).length;

  return <section className="assessmentPanel">
    <div className="assessmentTop">
      <div>
        <h2>第 {state.roundNumber + 1} 轮</h2>
        <p>看到单词后按真实熟悉程度选择，不需要刻意猜。</p>
      </div>
      <span>{answered}/5</span>
    </div>

    <div className="assessmentWords">
      {state.round.map(item => (
        <article className="assessmentWord" key={item.word}>
          <strong>{item.word}</strong>
          <div className="ratingButtons">
            {([
              ['known', '认识'],
              ['uncertain', '不确定'],
              ['unknown', '不认识']
            ] as const).map(([value, label]) => (
              <button
                key={value}
                className={ratings[item.word] === value ? 'selected' : ''}
                onClick={() => choose(item.word, value)}
              >
                {label}
              </button>
            ))}
          </div>
        </article>
      ))}
    </div>

    <button
      className="primary submitAssessment"
      disabled={answered !== 5}
      onClick={() => void submit()}
    >
      {state.roundNumber >= 4 ? '完成测试' : '下一轮'}
    </button>
  </section>;
}
