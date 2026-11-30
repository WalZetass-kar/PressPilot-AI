import * as THREE from 'three';

export interface OfficeAnimationClips {
  walk: THREE.AnimationClip;
  workTyping: THREE.AnimationClip;
  standConverse: THREE.AnimationClip;
  sitIdle: THREE.AnimationClip;
}

export interface AgentMixerBundle {
  mixer: THREE.AnimationMixer;
  actions: {
    walk: THREE.AnimationAction;
    workTyping: THREE.AnimationAction;
    standConverse: THREE.AnimationAction;
    sitIdle: THREE.AnimationAction;
  };
  weights: {
    walk: number;
    workTyping: number;
    standConverse: number;
    sitIdle: number;
  };
}

const _euler = new THREE.Euler();
const _quat = new THREE.Quaternion();

function makeQuatTrack(
  bonePath: string,
  times: number[],
  rotations: Array<[number, number, number]>
): THREE.QuaternionKeyframeTrack {
  const values: number[] = [];
  for (const [rx, ry, rz] of rotations) {
    _euler.set(rx, ry, rz, 'XYZ');
    _quat.setFromEuler(_euler);
    values.push(_quat.x, _quat.y, _quat.z, _quat.w);
  }
  const track = new THREE.QuaternionKeyframeTrack(bonePath, times, values);
  track.setInterpolation(THREE.InterpolateSmooth);
  return track;
}

function makeVecTrack(
  nodePath: string,
  times: number[],
  positions: Array<[number, number, number]>
): THREE.VectorKeyframeTrack {
  const values: number[] = [];
  for (const [x, y, z] of positions) {
    values.push(x, y, z);
  }
  const track = new THREE.VectorKeyframeTrack(nodePath, times, values);
  track.setInterpolation(THREE.InterpolateSmooth);
  return track;
}

/**
 * Shared procedural skeletal AnimationClips for all virtual office employees.
 * Bone names match the THREE.Bone hierarchy built in officeModels.ts.
 */
export function createOfficeAnimationClips(): OfficeAnimationClips {
  // 1. Walking gait cycle (1.0s loop)
  const walkTimes = [0, 0.25, 0.5, 0.75, 1.0];
  const walk = new THREE.AnimationClip('walk', 1.0, [
    makeVecTrack('Hips.position', walkTimes, [
      [0, 0.74, 0],
      [0, 0.775, 0],
      [0, 0.74, 0],
      [0, 0.775, 0],
      [0, 0.74, 0],
    ]),
    makeQuatTrack('Spine.quaternion', walkTimes, [
      [0.05, -0.05, 0],
      [0.06, 0, 0.015],
      [0.05, 0.05, 0],
      [0.06, 0, -0.015],
      [0.05, -0.05, 0],
    ]),
    makeQuatTrack('Head.quaternion', walkTimes, [
      [0.02, 0.05, 0],
      [0.02, 0, 0],
      [0.02, -0.05, 0],
      [0.02, 0, 0],
      [0.02, 0.05, 0],
    ]),
    makeQuatTrack('LeftHip.quaternion', walkTimes, [
      [0.54, 0, 0],
      [0.0, 0, 0],
      [-0.54, 0, 0],
      [0.0, 0, 0],
      [0.54, 0, 0],
    ]),
    makeQuatTrack('RightHip.quaternion', walkTimes, [
      [-0.54, 0, 0],
      [0.0, 0, 0],
      [0.54, 0, 0],
      [0.0, 0, 0],
      [-0.54, 0, 0],
    ]),
    makeQuatTrack('LeftKnee.quaternion', walkTimes, [
      [-0.12, 0, 0],
      [-0.58, 0, 0],
      [-0.25, 0, 0],
      [-0.08, 0, 0],
      [-0.12, 0, 0],
    ]),
    makeQuatTrack('RightKnee.quaternion', walkTimes, [
      [-0.25, 0, 0],
      [-0.08, 0, 0],
      [-0.12, 0, 0],
      [-0.58, 0, 0],
      [-0.25, 0, 0],
    ]),
    makeQuatTrack('LeftShoulder.quaternion', walkTimes, [
      [-0.42, 0, 0],
      [0.0, 0, 0],
      [0.42, 0, 0],
      [0.0, 0, 0],
      [-0.42, 0, 0],
    ]),
    makeQuatTrack('RightShoulder.quaternion', walkTimes, [
      [0.42, 0, 0],
      [0.0, 0, 0],
      [-0.42, 0, 0],
      [0.0, 0, 0],
      [0.42, 0, 0],
    ]),
    makeQuatTrack('LeftElbow.quaternion', walkTimes, [
      [0.32, 0, 0],
      [0.45, 0, 0],
      [0.55, 0, 0],
      [0.38, 0, 0],
      [0.32, 0, 0],
    ]),
    makeQuatTrack('RightElbow.quaternion', walkTimes, [
      [0.55, 0, 0],
      [0.38, 0, 0],
      [0.32, 0, 0],
      [0.45, 0, 0],
      [0.55, 0, 0],
    ]),
  ]);

  // 2. Active seated typing / desk work (1.2s loop)
  const typeTimes = [0, 0.3, 0.6, 0.9, 1.2];
  const workTyping = new THREE.AnimationClip('work_typing', 1.2, [
    makeVecTrack('Hips.position', typeTimes, [
      [0, 0.48, 0],
      [0, 0.486, 0],
      [0, 0.482, 0],
      [0, 0.487, 0],
      [0, 0.48, 0],
    ]),
    makeQuatTrack('Spine.quaternion', typeTimes, [
      [0.08, -0.02, 0],
      [0.1, 0.02, 0],
      [0.07, -0.01, 0],
      [0.09, 0.02, 0],
      [0.08, -0.02, 0],
    ]),
    makeQuatTrack('Head.quaternion', typeTimes, [
      [0.12, -0.07, 0],
      [0.1, 0.04, 0],
      [0.14, 0.08, 0],
      [0.11, -0.04, 0],
      [0.12, -0.07, 0],
    ]),
    makeQuatTrack('LeftHip.quaternion', [0, 1.2], [
      [Math.PI / 2, 0, 0],
      [Math.PI / 2, 0, 0],
    ]),
    makeQuatTrack('RightHip.quaternion', [0, 1.2], [
      [Math.PI / 2, 0, 0],
      [Math.PI / 2, 0, 0],
    ]),
    makeQuatTrack('LeftKnee.quaternion', [0, 1.2], [
      [-Math.PI / 2, 0, 0],
      [-Math.PI / 2, 0, 0],
    ]),
    makeQuatTrack('RightKnee.quaternion', [0, 1.2], [
      [-Math.PI / 2, 0, 0],
      [-Math.PI / 2, 0, 0],
    ]),
    makeQuatTrack('LeftShoulder.quaternion', typeTimes, [
      [0.16, 0, 0.04],
      [0.24, 0, 0.02],
      [0.14, 0, 0.05],
      [0.22, 0, 0.02],
      [0.16, 0, 0.04],
    ]),
    makeQuatTrack('RightShoulder.quaternion', typeTimes, [
      [0.22, 0, -0.02],
      [0.14, 0, -0.05],
      [0.24, 0, -0.02],
      [0.16, 0, -0.04],
      [0.22, 0, -0.02],
    ]),
    makeQuatTrack('LeftElbow.quaternion', typeTimes, [
      [Math.PI * 0.44, 0, 0],
      [Math.PI * 0.52, 0, 0],
      [Math.PI * 0.42, 0, 0],
      [Math.PI * 0.5, 0, 0],
      [Math.PI * 0.44, 0, 0],
    ]),
    makeQuatTrack('RightElbow.quaternion', typeTimes, [
      [Math.PI * 0.5, 0, 0],
      [Math.PI * 0.42, 0, 0],
      [Math.PI * 0.52, 0, 0],
      [Math.PI * 0.44, 0, 0],
      [Math.PI * 0.5, 0, 0],
    ]),
  ]);

  // 3. Standing collaboration / conversing cycle (2.4s loop)
  const standTimes = [0, 0.6, 1.2, 1.8, 2.4];
  const standConverse = new THREE.AnimationClip('stand_converse', 2.4, [
    makeVecTrack('Hips.position', standTimes, [
      [0, 0.74, 0],
      [0, 0.748, 0],
      [0, 0.74, 0],
      [0, 0.747, 0],
      [0, 0.74, 0],
    ]),
    makeQuatTrack('Spine.quaternion', standTimes, [
      [0.02, -0.06, 0],
      [0.04, 0.03, 0.02],
      [0.01, 0.07, 0],
      [0.03, -0.02, -0.02],
      [0.02, -0.06, 0],
    ]),
    makeQuatTrack('Head.quaternion', standTimes, [
      [0.03, -0.18, 0.02],
      [-0.04, 0.08, -0.02],
      [0.05, 0.2, 0.02],
      [-0.02, -0.06, 0],
      [0.03, -0.18, 0.02],
    ]),
    makeQuatTrack('LeftHip.quaternion', standTimes, [
      [0.04, 0, 0],
      [-0.02, 0, 0],
      [0.03, 0, 0],
      [-0.03, 0, 0],
      [0.04, 0, 0],
    ]),
    makeQuatTrack('RightHip.quaternion', standTimes, [
      [-0.04, 0, 0],
      [0.02, 0, 0],
      [-0.03, 0, 0],
      [0.03, 0, 0],
      [-0.04, 0, 0],
    ]),
    makeQuatTrack('LeftKnee.quaternion', [0, 2.4], [
      [0, 0, 0],
      [0, 0, 0],
    ]),
    makeQuatTrack('RightKnee.quaternion', [0, 2.4], [
      [0, 0, 0],
      [0, 0, 0],
    ]),
    makeQuatTrack('LeftShoulder.quaternion', standTimes, [
      [0.18, 0, 0.05],
      [0.36, 0, 0.1],
      [0.2, 0, 0.04],
      [0.3, 0, 0.08],
      [0.18, 0, 0.05],
    ]),
    makeQuatTrack('RightShoulder.quaternion', standTimes, [
      [0.32, 0, -0.08],
      [0.18, 0, -0.04],
      [0.42, 0, -0.1],
      [0.22, 0, -0.05],
      [0.32, 0, -0.08],
    ]),
    makeQuatTrack('LeftElbow.quaternion', standTimes, [
      [0.5, 0, 0],
      [0.8, 0, 0],
      [0.55, 0, 0],
      [0.72, 0, 0],
      [0.5, 0, 0],
    ]),
    makeQuatTrack('RightElbow.quaternion', standTimes, [
      [0.78, 0, 0],
      [0.52, 0, 0],
      [0.9, 0, 0],
      [0.6, 0, 0],
      [0.78, 0, 0],
    ]),
  ]);

  // 4. Seated idle / background office work (3.2s loop)
  const idleTimes = [0, 0.8, 1.6, 2.4, 3.2];
  const sitIdle = new THREE.AnimationClip('sit_idle', 3.2, [
    makeVecTrack('Hips.position', idleTimes, [
      [0, 0.48, 0],
      [0, 0.487, 0],
      [0, 0.482, 0],
      [0, 0.487, 0],
      [0, 0.48, 0],
    ]),
    makeQuatTrack('Spine.quaternion', idleTimes, [
      [0.03, -0.04, 0],
      [0.05, 0.03, 0],
      [0.02, 0.05, 0],
      [0.04, -0.02, 0],
      [0.03, -0.04, 0],
    ]),
    makeQuatTrack('Head.quaternion', idleTimes, [
      [0.04, -0.15, 0.02],
      [0.08, 0.05, -0.02],
      [0.02, 0.16, 0.03],
      [0.07, -0.03, -0.01],
      [0.04, -0.15, 0.02],
    ]),
    makeQuatTrack('LeftHip.quaternion', [0, 3.2], [
      [Math.PI / 2, 0, 0],
      [Math.PI / 2, 0, 0],
    ]),
    makeQuatTrack('RightHip.quaternion', [0, 3.2], [
      [Math.PI / 2, 0, 0],
      [Math.PI / 2, 0, 0],
    ]),
    makeQuatTrack('LeftKnee.quaternion', [0, 3.2], [
      [-Math.PI / 2, 0, 0],
      [-Math.PI / 2, 0, 0],
    ]),
    makeQuatTrack('RightKnee.quaternion', [0, 3.2], [
      [-Math.PI / 2, 0, 0],
      [-Math.PI / 2, 0, 0],
    ]),
    makeQuatTrack('LeftShoulder.quaternion', idleTimes, [
      [0.08, 0, 0.03],
      [0.14, 0, 0.02],
      [0.06, 0, 0.03],
      [0.12, 0, 0.02],
      [0.08, 0, 0.03],
    ]),
    makeQuatTrack('RightShoulder.quaternion', idleTimes, [
      [0.12, 0, -0.02],
      [0.07, 0, -0.03],
      [0.15, 0, -0.02],
      [0.08, 0, -0.03],
      [0.12, 0, -0.02],
    ]),
    makeQuatTrack('LeftElbow.quaternion', idleTimes, [
      [Math.PI * 0.4, 0, 0],
      [Math.PI * 0.46, 0, 0],
      [Math.PI * 0.39, 0, 0],
      [Math.PI * 0.45, 0, 0],
      [Math.PI * 0.4, 0, 0],
    ]),
    makeQuatTrack('RightElbow.quaternion', idleTimes, [
      [Math.PI * 0.45, 0, 0],
      [Math.PI * 0.39, 0, 0],
      [Math.PI * 0.46, 0, 0],
      [Math.PI * 0.41, 0, 0],
      [Math.PI * 0.45, 0, 0],
    ]),
  ]);

  walk.optimize();
  workTyping.optimize();
  standConverse.optimize();
  sitIdle.optimize();

  return { walk, workTyping, standConverse, sitIdle };
}

export function createAgentMixerBundle(
  root: THREE.Object3D,
  clips: OfficeAnimationClips,
  agentIndex: number
): AgentMixerBundle {
  const mixer = new THREE.AnimationMixer(root);

  const walk = mixer.clipAction(clips.walk);
  const workTyping = mixer.clipAction(clips.workTyping);
  const standConverse = mixer.clipAction(clips.standConverse);
  const sitIdle = mixer.clipAction(clips.sitIdle);

  const phaseOffset = (agentIndex * 0.37) % 1.0;
  const speedScale = 0.92 + (agentIndex % 4) * 0.05;

  for (const action of [walk, workTyping, standConverse, sitIdle]) {
    action.loop = THREE.LoopRepeat;
    action.timeScale = speedScale;
    action.time = phaseOffset * action.getClip().duration;
    action.play();
  }

  walk.setEffectiveWeight(0);
  workTyping.setEffectiveWeight(0);
  standConverse.setEffectiveWeight(0);
  sitIdle.setEffectiveWeight(1);

  return {
    mixer,
    actions: { walk, workTyping, standConverse, sitIdle },
    weights: { walk: 0, workTyping: 0, standConverse: 0, sitIdle: 1 },
  };
}

export function updateAgentMixerWeights(
  bundle: AgentMixerBundle,
  targetPose: 'walk' | 'work_typing' | 'stand_converse' | 'sit_idle',
  dt: number,
  walkSpeedScale = 1
) {
  const lambda = 9;
  const alpha = 1 - Math.exp(-lambda * dt);

  const targets = {
    walk: targetPose === 'walk' ? 1 : 0,
    workTyping: targetPose === 'work_typing' ? 1 : 0,
    standConverse: targetPose === 'stand_converse' ? 1 : 0,
    sitIdle: targetPose === 'sit_idle' ? 1 : 0,
  };

  bundle.weights.walk = THREE.MathUtils.lerp(bundle.weights.walk, targets.walk, alpha);
  bundle.weights.workTyping = THREE.MathUtils.lerp(
    bundle.weights.workTyping,
    targets.workTyping,
    alpha
  );
  bundle.weights.standConverse = THREE.MathUtils.lerp(
    bundle.weights.standConverse,
    targets.standConverse,
    alpha
  );
  bundle.weights.sitIdle = THREE.MathUtils.lerp(bundle.weights.sitIdle, targets.sitIdle, alpha);

  bundle.actions.walk.timeScale = walkSpeedScale;
  bundle.actions.walk.setEffectiveWeight(bundle.weights.walk);
  bundle.actions.workTyping.setEffectiveWeight(bundle.weights.workTyping);
  bundle.actions.standConverse.setEffectiveWeight(bundle.weights.standConverse);
  bundle.actions.sitIdle.setEffectiveWeight(bundle.weights.sitIdle);

  bundle.mixer.update(dt);
}
