/**
 * What the shoes module reports, and how it is set up.
 */

import type { ARCameraFrame, Quat, Vec3 } from '../../session/types';
import type { ShoeDetectorFactory } from './detector';

/** Where the page hosts Google's Objectron (`@mediapipe/objectron`), all of its files in one folder. */
export interface ObjectronFiles {
  /** The folder's address, with or without a slash at its end. */
  folder: string;
}

/** Which foot a shoe is on, by the way both point. */
export type ShoeSide = 'left' | 'right';

/**
 * A session whose camera shoes are looked for in: the AR session (the back
 * camera, `ARSession`), or anything else with the first two members.
 */
export interface ShoesCamera {
  /** Called with every frame drawn, before the scene is drawn. Returns a function that stops it. */
  onFrame(callback: (frame: unknown) => void): () => void;
  /** The camera's new frame in the frame being drawn, with its lens and where the camera was; null in the others. */
  cameraFrame(): ARCameraFrame | null;
  /** The floor, once one has been found (the AR session has it): shoes at rest stand on it, and are measured by it. */
  readonly floor?: { centre: Vec3 } | null;
  /** What a line of sight lands on (the AR session has it): asked for the floor round the feet until a floor has been found. */
  hitTest?(x: number, y: number): { position: Vec3; upright: boolean; kind: string } | null;
  /** Called when tracking starts afresh and the world with it. */
  onReset?(callback: () => void): () => void;
  /** Called when the world is made larger or smaller about its origin. */
  onRescale?(callback: (factor: number) => void): () => void;
}

/** How shoes are looked for. */
export interface ShoesOptions {
  /** The session (or sessions: one runs at a time) whose camera shoes are looked for in. */
  session: ShoesCamera | readonly ShoesCamera[];
  /** Where the page hosts Google's Objectron. */
  objectron: ObjectronFiles;
  /**
   * The worker's script (`quar-shoes-worker.js`, hosted beside the page), or
   * what makes the worker. With it the page draws on while the model looks,
   * and it looks more often; without it, or in a browser where it cannot
   * run there, the page itself looks.
   */
  worker?: string | URL | (() => Worker);
  /**
   * How long a shoe is taken to be until the floor has said it, in the
   * world's units (0.29 unless given, which is metres where the world is in
   * metres).
   */
  usualLength?: number;
  /** Whether to look for the legs too, which hide part of a shoe (yes unless told otherwise; `WornShoe` needs it). */
  legs?: boolean;
  /** How sure the model must be to take something for a shoe, 0 to 1 (0.15 unless given: dark shoes under trousers are found no surer than that). */
  confidence?: number;
  /**
   * The least time between the beginnings of two looks, in milliseconds.
   * Unless given: in a worker one look after another while a foot moves, and
   * half of the time while both stand; in the page no more than two thirds
   * and one third.
   */
  every?: number;
  /** What finds the shoes: Objectron, unless a test hands in a stand-in. */
  detector?: ShoeDetectorFactory;
}

/**
 * The leg in front of a shoe, as one look saw it: how likely each point of a
 * rectangle is to show the leg, the rectangle being given in the shoe's own
 * space (as `position` and `rotation` have it), so that it goes with the shoe.
 */
export interface ShoeLeg {
  width: number;
  height: number;
  /** 0 (not the leg) to 1, rows from the top. */
  mask: Float32Array;
  /** The rectangle's corners in the shoe's space: top left, top right, bottom left, bottom right. */
  corners: readonly [Vec3, Vec3, Vec3, Vec3];
  /** Which way it goes up from the ankle, in the shoe's space, one long. */
  way: Vec3;
  /** How well its colours told it from the shoe, 0 (an average leg is given) to 1. */
  told: number;
}

/** A shoe on a foot, in the session's world. */
export interface Shoe {
  side: ShoeSide;
  /** Whether it is there to be drawn: seen in the last looks, or out of the camera's view where it was last seen. */
  visible: boolean;
  /** Whether it stands still on the floor. */
  resting: boolean;
  /** The middle of its sole, on the ground side. */
  position: Vec3;
  /** How it is turned: X to the shoe's own left, Y up out of it, Z towards the toe. */
  rotation: Quat;
  /** How long, wide and high it is, in the world's units, steadied over many looks. */
  length: number;
  width: number;
  height: number;
  /** The leg over it, in the last look that saw it; a new object with every such look. */
  leg: ShoeLeg | null;
  /** When it was last seen (milliseconds on the page's clock). */
  seen: number;
}

/** A foot put down after it moved. */
export interface ShoeStep {
  side: ShoeSide;
  /** Where the middle of the sole came down. */
  position: Vec3;
  /** How fast the foot went before, at its fastest, in the world's units a second. */
  speed: number;
}

/** What `Shoes.onFrame` is told, with every frame drawn. */
export interface ShoesFrame {
  /** The frame's time (`performance.now()`). */
  time: number;
  /** Whether what the model saw in a new look was taken in before this frame. */
  looked: boolean;
  left: Shoe;
  right: Shoe;
}

/**
 * What there is to wait for before shoes are drawn: 'model' (still loading),
 * 'floor' (the session has not found it, and without it nobody knows how far
 * off the feet are: ask for a slow move from side to side), 'shoes' (none in
 * the picture), or null.
 */
export type ShoesWaiting = 'model' | 'floor' | 'shoes' | null;

/** What the shoes report about themselves, for a readout. */
export interface ShoesDetails {
  /** How long a look takes, in milliseconds, averaged over the last second. */
  modelMs: number;
  /** How many looks were made in the last second. */
  looksPerSecond: number;
  /** Whether the model runs in a worker, beside the page. */
  aside: boolean;
  /** How many shoes the last look found. */
  found: number;
  /**
   * How long the shoes are, by the floor they stand on, in the world's
   * units; null until enough looks at resting shoes agree. An estimate: one
   * camera and one model, a few per cent out either way.
   */
  length: number | null;
}
