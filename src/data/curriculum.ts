import { LESSON_INDEX, type DeepLink, type LessonId, type LessonSummary, type TrackId } from './curriculumIndex'
import { LESSON_ANSWERS } from './lessonAnswers'
import { LESSON_ARTICLES, type LessonArticle } from './lessonArticles'
import { LESSON_FIELDWORK, type LessonFieldwork } from './lessonFieldwork'

export { TRACKS } from './curriculumIndex'
export type { DeepLink, PresetValue, Track, TrackId, WorkspaceTab } from './curriculumIndex'

export interface Lesson extends LessonSummary, LessonArticle {
  checkAnswers: (typeof LESSON_ANSWERS)[LessonId]
  labDeepLink: DeepLink
  fieldwork: LessonFieldwork
}

const trackLabs: Record<TrackId, DeepLink> = {
  optics: { targetTab: 'lab', presetParams: { sceneId: 'stereo' } },
  spatial: { targetTab: 'lab', presetParams: { sceneId: 'coordinates' } },
  graphics: { targetTab: 'lab', presetParams: { sceneId: 'gpu' } },
  pipeline: { targetTab: 'lab', presetParams: { sceneId: 'coordinates' } },
  ux: { targetTab: 'lab', presetParams: { sceneId: 'locomotion' } },
  career: { targetTab: 'calculators', presetParams: { panel: 'frame-budget' } },
}
const lessonLabs: Partial<Record<LessonId, DeepLink>> = {
  'graphics-3': { targetTab: 'lab', presetParams: { sceneId: 'gpu', overdraw: 4 } },
  'pipeline-2': { targetTab: 'lab', presetParams: { sceneId: 'coordinates', hierarchy: true } },
  'pipeline-3': { targetTab: 'lab', presetParams: { sceneId: 'coordinates', from: 'blender', to: 'unreal', unrealCentimeters: true } },
  'pipeline-4': { targetTab: 'calculators', presetParams: { panel: 'frame-budget', msaa: true } },
  'career-2': { targetTab: 'calculators', presetParams: { panel: 'frame-budget', hz: 90, gpuMs: 14.2 } },
}

export const LESSONS: readonly Lesson[] = LESSON_INDEX.map((summary) => {
  const { id, deepLink, trackId } = summary
  return {
    ...summary,
    ...LESSON_ARTICLES[id],
    fieldwork: LESSON_FIELDWORK[id],
    checkAnswers: LESSON_ANSWERS[id],
    labDeepLink: deepLink.targetTab === 'lab' || deepLink.targetTab === 'calculators'
      ? deepLink : lessonLabs[id] ?? trackLabs[trackId],
  }
})
