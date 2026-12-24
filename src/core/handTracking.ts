import type { Engine } from './actionMap'
import type { GeneratedFile } from './generators'
import { safeName } from './safeName'
import { clamp } from './spatialMath'

// XrHandJointEXT order. The thumb has no intermediate phalanx.
export const OPENXR_HAND_JOINTS = [
  'Palm', 'Wrist',
  'ThumbMetacarpal', 'ThumbProximal', 'ThumbDistal', 'ThumbTip',
  'IndexMetacarpal', 'IndexProximal', 'IndexIntermediate', 'IndexDistal', 'IndexTip',
  'MiddleMetacarpal', 'MiddleProximal', 'MiddleIntermediate', 'MiddleDistal', 'MiddleTip',
  'RingMetacarpal', 'RingProximal', 'RingIntermediate', 'RingDistal', 'RingTip',
  'LittleMetacarpal', 'LittleProximal', 'LittleIntermediate', 'LittleDistal', 'LittleTip',
] as const

export interface HandPoseInput {
  pinchDistanceMm: number
  thumbCurl: number
  indexCurl: number
  middleCurl: number
  ringCurl: number
  littleCurl: number
  palmFacing: 'user' | 'down' | 'forward'
  jitterMm: number
}

export interface GestureRule {
  id: string
  name: string
  pinchEnterMm: number
  pinchExitMm: number
  curlThresholdPct: number
  requirePalmUser: boolean
  mode: 'pinch' | 'grab' | 'point' | 'palm-menu'
}

export const HAND_TRACKING_LIMITS = {
  pinchDistanceMm: [5, 120],
  curlPct: [0, 100],
  jitterMm: [0, 15],
  pinchEnterMm: [10, 50],
  pinchExitMaxMm: 120,
  curlThresholdPct: [20, 90],
} as const

export const DEFAULT_GESTURE_RULE: GestureRule = {
  id: 'hand-gesture',
  name: 'HandGesture',
  mode: 'pinch',
  pinchEnterMm: 24,
  pinchExitMm: 36,
  curlThresholdPct: 55,
  requirePalmUser: false,
}

type PosePreset = { id: string; name: string; mode: GestureRule['mode']; pose: HandPoseInput }

export const HAND_POSE_PRESETS = [
  { id: 'pinch-select', name: 'Pinch Select', mode: 'pinch',
    pose: { pinchDistanceMm: 14, thumbCurl: 45, indexCurl: 35, middleCurl: 22, ringCurl: 28, littleCurl: 32, palmFacing: 'forward', jitterMm: 2 } },
  { id: 'grab-fist', name: 'Grab Fist', mode: 'grab',
    pose: { pinchDistanceMm: 38, thumbCurl: 72, indexCurl: 93, middleCurl: 95, ringCurl: 92, littleCurl: 90, palmFacing: 'down', jitterMm: 3 } },
  { id: 'index-point', name: 'Index Point', mode: 'point',
    pose: { pinchDistanceMm: 76, thumbCurl: 48, indexCurl: 5, middleCurl: 88, ringCurl: 92, littleCurl: 92, palmFacing: 'forward', jitterMm: 2 } },
  { id: 'palm-menu', name: 'Palm Menu', mode: 'palm-menu',
    pose: { pinchDistanceMm: 82, thumbCurl: 8, indexCurl: 6, middleCurl: 5, ringCurl: 8, littleCurl: 10, palmFacing: 'user', jitterMm: 2 } },
  { id: 'open-relaxed', name: 'Open Relaxed', mode: 'palm-menu',
    pose: { pinchDistanceMm: 70, thumbCurl: 15, indexCurl: 18, middleCurl: 23, ringCurl: 25, littleCurl: 32, palmFacing: 'down', jitterMm: 2 } },
  { id: 'peace', name: 'Peace', mode: 'point',
    pose: { pinchDistanceMm: 85, thumbCurl: 68, indexCurl: 6, middleCurl: 8, ringCurl: 90, littleCurl: 92, palmFacing: 'user', jitterMm: 3 } },
] as const satisfies readonly PosePreset[]

const curlKeys = ['thumbCurl', 'indexCurl', 'middleCurl', 'ringCurl', 'littleCurl'] as const
const curlConditions = {
  grab: { curled: curlKeys, extended: [] },
  point: { curled: ['middleCurl', 'ringCurl', 'littleCurl'], extended: ['indexCurl'] },
  'palm-menu': { curled: [], extended: curlKeys },
} as const

// Infinities resolve to the corresponding bound; NaN uses a neutral default.
const bounded = (n: number, range: readonly [number, number], fallback: number) =>
  clamp(Number.isNaN(n) ? fallback : n, ...range)

export function normalizeGestureRule(rule: GestureRule): GestureRule {
  const limits = HAND_TRACKING_LIMITS
  const pinchEnterMm = bounded(rule.pinchEnterMm, limits.pinchEnterMm, DEFAULT_GESTURE_RULE.pinchEnterMm)
  return {
    ...rule,
    pinchEnterMm,
    pinchExitMm: bounded(rule.pinchExitMm, [pinchEnterMm + 1, limits.pinchExitMaxMm], DEFAULT_GESTURE_RULE.pinchExitMm),
    curlThresholdPct: bounded(rule.curlThresholdPct, limits.curlThresholdPct, DEFAULT_GESTURE_RULE.curlThresholdPct),
  }
}

type GestureResult = {
  active: boolean
  chatterRisk: 'low' | 'medium' | 'high'
  hysteresisBandMm: number
  jointCount: typeof OPENXR_HAND_JOINTS['length']
  advice: string[]
} & ({ marginMm: number; marginPct?: never } | { marginMm?: never; marginPct: number })

export function evaluateGesture(pose: HandPoseInput, rule: GestureRule, previouslyActive: boolean): GestureResult {
  const { mode, requirePalmUser, pinchEnterMm, pinchExitMm, curlThresholdPct } = normalizeGestureRule(rule)
  const limits = HAND_TRACKING_LIMITS
  const hysteresisBandMm = pinchExitMm - pinchEnterMm
  const palmMatches = !requirePalmUser || pose.palmFacing === 'user'
  const advice = palmMatches ? [] : ['掌をユーザー側へ向けると判定できます。']
  const shared = { hysteresisBandMm, jointCount: OPENXR_HAND_JOINTS.length, advice }

  if (mode === 'pinch') {
    const distance = bounded(pose.pinchDistanceMm, limits.pinchDistanceMm, limits.pinchDistanceMm[1])
    const jitter = bounded(pose.jitterMm, limits.jitterMm, 0)
    const chatterRisk = jitter > hysteresisBandMm ? 'high' : 2 * jitter >= hysteresisBandMm ? 'medium' : 'low'
    if (chatterRisk !== 'low') advice.push('Enter と Exit の間隔を広げると、距離の揺れによる発火と解除の反復を抑えられます。')
    const marginMm = (previouslyActive ? pinchExitMm : pinchEnterMm) - distance
    return { ...shared, marginMm, active: palmMatches && (previouslyActive ? marginMm > 0 : marginMm >= 0), chatterRisk }
  }

  const { curled, extended } = curlConditions[mode]
  const curl = (key: typeof curlKeys[number]) => bounded(pose[key], limits.curlPct, 50)
  const marginPct = Math.min(
    ...curled.map(key => curl(key) - curlThresholdPct),
    ...extended.map(key => curlThresholdPct - curl(key)),
  )
  return { ...shared, marginPct, active: palmMatches && marginPct >= 0, chatterRisk: 'low' }
}

export function generateHandGestureCode(engine: Engine, rule: GestureRule, name = rule.name): GeneratedFile {
  const base = safeName(name)
  const { mode, pinchEnterMm, pinchExitMm, curlThresholdPct, requirePalmUser } = normalizeGestureRule(rule)
  const conditions = mode === 'pinch'
    ? [`(pinchMm <= ${pinchEnterMm} || (previouslyActive && pinchMm < ${pinchExitMm}))`]
    : [
      ...curlConditions[mode].curled.map(key => `${key} >= ${curlThresholdPct}`),
      ...curlConditions[mode].extended.map(key => `${key} <= ${curlThresholdPct}`),
    ]
  if (requirePalmUser) conditions.unshift('palmFacesUser')
  const predicate = conditions.join(' && ')
  const godotPredicate = predicate.replaceAll(' && ', ' and ').replaceAll(' || ', ' or ')
  const note = [
    'Call once per tracked hand per frame and feed the returned state back as previouslyActive.',
    'Supply finger curls calibrated to 0–100% and palmFacesUser from your hand pose estimator.',
  ]

  switch (engine) {
    case 'unity': return { filename: base + '.cs', language: 'csharp', content: `using UnityEngine;
using UnityEngine.XR.Hands;

// Enable OpenXR Hand Tracking and install XR Hands.
${note.map(line => '// ' + line).join('\n')}
public static class Gesture_${base}
{
    public static bool Evaluate(
        XRHandSubsystem subsystem, bool left, bool previouslyActive, bool palmFacesUser,
        float thumbCurl, float indexCurl, float middleCurl, float ringCurl, float littleCurl)
    {
        if (subsystem == null || !subsystem.running) return false;
        var hand = left ? subsystem.leftHand : subsystem.rightHand;
        if (!hand.isTracked) return false;

        if (!hand.GetJoint(XRHandJointID.ThumbTip).TryGetPose(out Pose thumb) ||
            !hand.GetJoint(XRHandJointID.IndexTip).TryGetPose(out Pose index)) return false;

        float pinchMm = Mathf.Clamp(Vector3.Distance(thumb.position, index.position) * 1000f, 5f, 120f);
        return ${predicate};
    }
}
` }
    case 'unreal': return { filename: base + '.h', language: 'cpp', content: `#pragma once
#include "CoreMinimal.h"
#include "HeadMountedDisplayTypes.h"

// Add HeadMountedDisplay to your module dependencies and enable OpenXR hand tracking.
// Pass FXRMotionControllerData from the legacy UE5 motion-controller API.
// WorldToMeters defaults to 100 world units per meter.
${note.map(line => '// ' + line).join('\n')}
struct Gesture_${base}
{
    static bool Evaluate(
        const FXRMotionControllerData& Hand, double WorldToMeters, bool previouslyActive,
        bool palmFacesUser, float thumbCurl, float indexCurl, float middleCurl,
        float ringCurl, float littleCurl)
    {
        const int32 Thumb = static_cast<int32>(EHandKeypoint::ThumbTip);
        const int32 Index = static_cast<int32>(EHandKeypoint::IndexTip);
        if (!Hand.bValid || Hand.TrackingStatus == ETrackingStatus::NotTracked ||
            !Hand.HandKeyPositions.IsValidIndex(Thumb) ||
            !Hand.HandKeyPositions.IsValidIndex(Index) || WorldToMeters <= 0.0) return false;

        const double pinchMm = FMath::Clamp(
            FVector::Dist(Hand.HandKeyPositions[Thumb], Hand.HandKeyPositions[Index])
                * 1000.0 / WorldToMeters, 5.0, 120.0);
        return ${predicate};
    }
};
` }
    case 'godot': return { filename: base + '.gd', language: 'gdscript', content: `extends RefCounted

# Enable OpenXR hand tracking in Project Settings (Godot 4).
# XRHandTracker reads OpenXRHand data via XRServer.
${note.map(line => '# ' + line).join('\n')}
static func evaluate(
    left: bool, previouslyActive: bool, palmFacesUser: bool,
    thumbCurl: float, indexCurl: float, middleCurl: float, ringCurl: float, littleCurl: float
) -> bool:
    var path := &"/user/hand_tracker/left" if left else &"/user/hand_tracker/right"
    var hand := XRServer.get_tracker(path) as XRHandTracker
    if hand == null or not hand.has_tracking_data:
        return false

    var thumb := XRHandTracker.HAND_JOINT_THUMB_TIP
    var index := XRHandTracker.HAND_JOINT_INDEX_FINGER_TIP
    var valid := XRHandTracker.HAND_JOINT_FLAG_POSITION_VALID
    if (hand.get_hand_joint_flags(thumb) & valid) == 0 or (hand.get_hand_joint_flags(index) & valid) == 0:
        return false

    var thumb_pos := hand.get_hand_joint_transform(thumb).origin
    var index_pos := hand.get_hand_joint_transform(index).origin
    var pinchMm := clampf(thumb_pos.distance_to(index_pos) * 1000.0, 5.0, 120.0)
    return ${godotPredicate}
` }
    case 'webxr': return { filename: base + '.ts', language: 'typescript', content: `/// <reference types="webxr" />

// Request "hand-tracking" on the XRSession; pass inputSource.hand from the XR frame.
${note.map(line => '// ' + line).join('\n')}
export function evaluateHandGesture(
  frame: XRFrame, hand: XRHand | undefined, space: XRReferenceSpace,
  previouslyActive: boolean, palmFacesUser: boolean,
  thumbCurl: number, indexCurl: number, middleCurl: number, ringCurl: number, littleCurl: number,
): boolean {
  const thumbJoint = hand?.get("thumb-tip");
  const indexJoint = hand?.get("index-finger-tip");
  if (!thumbJoint || !indexJoint) return false;
  const thumb = frame.getJointPose?.(thumbJoint, space)?.transform.position;
  const index = frame.getJointPose?.(indexJoint, space)?.transform.position;
  if (!thumb || !index) return false;

  const distanceMm = Math.hypot(thumb.x - index.x, thumb.y - index.y, thumb.z - index.z) * 1000;
  const pinchMm = Math.min(120, Math.max(5, distanceMm));
  return ${predicate};
}
` }
  }
}
