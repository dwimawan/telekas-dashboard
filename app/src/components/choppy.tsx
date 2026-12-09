// Choppy, the reindeer mascot. Poses are cut from the brand sheets into public/choppy/{3d,2d}/*.webp
// (transparent, 384×384 canvas, feet on the baseline; `hero` keeps its own proportions).
// The app uses the 3D set; the flat 2D set stays shipped for places that need a calmer look.

export type Pose =
  | 'hero'       // holding a phone beside a QR stand (sign-in, scan/receipt)
  | 'peek'       // head and paws only, rests on the top edge of a box (chat, ask, voice)
  | 'laugh'      // happy, eyes squeezed shut, arm up
  | 'happy'      // open smile, head only
  | 'wink'       // wink with a heart
  | 'surprised'  // wide-eyed, sparks
  | 'sleep'      // curled up asleep, zzz
  | 'coffee'     // sipping a paw-print coffee
  | 'heart'      // hugging a heart
  | 'cheer'      // pom-poms
  | 'head'       // bare head, for tiny avatars
  | 'avatar';    // head on a blue disc

export type Style = '3d' | '2d';

// The 2D sheet has no `happy` or `head`; those fall back to the closest flat pose.
const FLAT: Partial<Record<Pose, string>> = { happy: 'peek', head: 'avatar' };

export function choppySrc(pose: Pose, style: Style = '3d'): string {
  const file = style === '2d' ? FLAT[pose] ?? pose : pose;
  return `/choppy/${style}/${file}.webp`;
}

/** One pose as a decorative image. `size` is the CSS width in px (height follows; the canvas is square except `hero`). */
export function Choppy({ pose, size, style = '3d', className }: { pose: Pose; size?: number; style?: Style; className?: string }) {
  return (
    <img
      className={`choppy choppy-${pose}${className ? ` ${className}` : ''}`}
      src={choppySrc(pose, style)}
      width={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      decoding="async"
    />
  );
}
