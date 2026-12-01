"""Prepares a seamlessly looping, black-isolated, color-graded H.264 real hearth fire video
from legally licensed Wikimedia Commons footage (`CC BY 3.0`, author: free video library)
for Three.js VideoTexture integration in Vintage Noel Spatial V2.

Source:
  File:Fantastic-fireplace-fire-chimney-hearth- background - texture - motion graphics - free video library.webm
  URL: https://commons.wikimedia.org/wiki/File:Fantastic-fireplace-fire-chimney-hearth-_background_-_texture_-_motion_graphics_-_free_video_library.webm
  License: Creative Commons Attribution 3.0 Unported (CC BY 3.0)
"""
import math
import os
import shutil
import bpy
import numpy as np

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "public", "scenes", "vintage25d", "spatial-v2")
SCRATCH = r"C:\Users\zhangzhe\.gemini\antigravity\brain\d8d84173-2197-4143-b9fd-a66b1f13a250\scratch"
SRC_WEBM = os.path.join(SCRATCH, "fire_candidates", "real_hearth_ccby3.webm")
RAW_DIR = os.path.join(SCRATCH, "fire_real_raw")
LOOP_DIR = os.path.join(SCRATCH, "fire_real_loop")
OUT_MP4 = os.path.join(OUT_DIR, "hearth_fire_loop.mp4")

START_FRAME = 72     # ~3.0s into source clip
LOOP_LEN = 84        # 3.50s @ 24fps seamless loop
XFADE_LEN = 24       # 1.00s cosine crossfade
FPS = 24
OUT_W = 360
OUT_H = 384


def extract_raw_frames():
    if os.path.exists(RAW_DIR):
        shutil.rmtree(RAW_DIR, ignore_errors=True)
    os.makedirs(RAW_DIR, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.sequence_editor_create()
    seq = scene.sequence_editor
    strip = seq.strips.new_movie("SrcFire", SRC_WEBM, 1, 1)

    # Crop tightly around central burning oak-wood hearth flames (1920x1080 -> centered fire region)
    # Using VSE transform to crop x:[18%..82%] and y:[12%..96%] directly into 360x384 cleanly!
    scene.render.resolution_x = OUT_W
    scene.render.resolution_y = OUT_H
    scene.render.resolution_percentage = 100
    scene.render.fps = FPS
    scene.view_settings.view_transform = "Standard"
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"

    # Scale source so central burning wood hearth fills 360x384 nicely
    strip.transform.scale_x = 0.44
    strip.transform.scale_y = 0.44
    strip.transform.offset_x = 0
    strip.transform.offset_y = 32

    total_raw = LOOP_LEN + XFADE_LEN
    scene.frame_start = START_FRAME
    scene.frame_end = START_FRAME + total_raw - 1
    scene.render.filepath = os.path.join(RAW_DIR, "raw_")
    bpy.ops.render.render(animation=True)
    print(f"[FIRE VIDEO] Extracted {total_raw} cropped frames from CC BY 3.0 real hearth clip.")


def isolate_grade_and_loop():
    if os.path.exists(LOOP_DIR):
        shutil.rmtree(LOOP_DIR, ignore_errors=True)
    os.makedirs(LOOP_DIR, exist_ok=True)
    os.makedirs(OUT_DIR, exist_ok=True)

    files = sorted(f for f in os.listdir(RAW_DIR) if f.endswith(".png"))
    assert len(files) >= LOOP_LEN + XFADE_LEN, f"Expected >= {LOOP_LEN + XFADE_LEN} frames, got {len(files)}"

    def load_rgb(idx):
        p = os.path.join(RAW_DIR, files[idx])
        img = bpy.data.images.load(p, check_existing=False)
        w, h = img.size[0], img.size[1]
        arr = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(arr)
        bpy.data.images.remove(img)
        return arr.reshape((h, w, 4))[::-1, :, :3].copy()  # top-down RGB [0..1]

    def save_rgb(rgb_topdown, path):
        h, w, _ = rgb_topdown.shape
        rgba = np.ones((h, w, 4), dtype=np.float32)
        rgba[:, :, :3] = np.clip(rgb_topdown, 0.0, 1.0)
        img = bpy.data.images.new(os.path.basename(path), width=w, height=h, alpha=False)
        img.pixels.foreach_set(rgba[::-1].ravel())
        s = bpy.context.scene
        s.render.image_settings.file_format = "PNG"
        s.render.image_settings.color_mode = "RGB"
        img.save_render(path, scene=s)
        bpy.data.images.remove(img)

    yy, xx = np.mgrid[0:OUT_H, 0:OUT_W]
    nx = (xx + 0.5) / OUT_W
    ny = (yy + 0.5) / OUT_H
    # Soft arched perimeter vignette so flames sit naturally inside V4 firebox with zero rectangular border
    edge_x = np.clip(np.minimum(nx / 0.14, (1.0 - nx) / 0.14), 0.0, 1.0)
    edge_top = np.clip((ny - 0.05) / 0.18, 0.0, 1.0)
    edge_bot = np.clip((0.99 - ny) / 0.10, 0.0, 1.0)
    vignette = (edge_x * edge_top * edge_bot) ** 0.85

    def process_frame(rgb):
        r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
        # Separate real luminous golden-orange wood flames & hot embers cleanly from dark red brick backwall:
        # Require real green-channel flame energy to suppress tiny bright red brick dust specks in upper cavity!
        flame_energy = g * 1.55 + b * 0.80 + np.maximum(0.0, r - 0.62) * 0.85
        g_clean = np.clip((g - 0.085) / 0.14, 0.0, 1.0)
        mask = np.clip((flame_energy - 0.18) / 0.28, 0.0, 1.0) * g_clean
        mask = mask * mask * (3.0 - 2.0 * mask)
        # Keep gentle glowing ember warmth right along bottom log bed (ny > 0.74)
        ember_boost = np.clip((ny - 0.74) / 0.20, 0.0, 1.0) * np.clip((r - 0.38) / 0.34, 0.0, 1.0) * 0.42
        gate = np.clip(np.maximum(mask, ember_boost) * vignette, 0.0, 1.0)

        # Warm DSLR hearth color grading matching V4 amber-gold wood fire
        out = np.empty_like(rgb)
        out[:, :, 0] = np.clip((r * 1.04) * gate, 0.0, 1.0)
        out[:, :, 1] = np.clip((g * 1.08 + np.maximum(0.0, g - 0.35) * 0.12) * gate, 0.0, 1.0)
        out[:, :, 2] = np.clip((b * 0.88 + np.maximum(0.0, g - 0.55) * 0.16) * gate, 0.0, 1.0)
        return out

    # Process & cosine-crossfade tail XFADE_LEN frames onto head XFADE_LEN frames for 100% seamless loop
    processed = [process_frame(load_rgb(i)) for i in range(LOOP_LEN + XFADE_LEN)]
    for i in range(LOOP_LEN):
        arr = processed[i]
        if i < XFADE_LEN:
            tail = processed[LOOP_LEN + i]
            t = (i + 0.5) / float(XFADE_LEN)
            w = 0.5 - 0.5 * math.cos(t * math.pi)
            arr = arr * w + tail * (1.0 - w)
        save_rgb(arr, os.path.join(LOOP_DIR, f"fire_{i + 1:04d}.png"))
        if i in (0, 28, 56):
            save_rgb(arr, os.path.join(SCRATCH, f"qa_real_fire_f{i + 1:02d}.png"))

    # Encode compact H.264 MP4 via Blender VSE
    bpy.ops.wm.read_factory_settings(use_empty=True)
    vse = bpy.context.scene
    vse.sequence_editor_create()
    seq = vse.sequence_editor
    loop_files = sorted(f for f in os.listdir(LOOP_DIR) if f.endswith(".png"))
    strip = seq.strips.new_image("HearthLoop", os.path.join(LOOP_DIR, loop_files[0]), 1, 1)
    for f in loop_files[1:]:
        strip.elements.append(f)

    vse.frame_start = 1
    vse.frame_end = len(loop_files)
    vse.render.resolution_x = OUT_W
    vse.render.resolution_y = OUT_H
    vse.render.resolution_percentage = 100
    vse.render.fps = FPS
    vse.view_settings.view_transform = "Standard"
    vse.render.image_settings.media_type = "VIDEO"
    vse.render.ffmpeg.format = "MPEG4"
    vse.render.ffmpeg.codec = "H264"
    vse.render.ffmpeg.constant_rate_factor = "MEDIUM"
    vse.render.ffmpeg.ffmpeg_preset = "GOOD"
    vse.render.filepath = OUT_MP4
    bpy.ops.render.render(animation=True)

    size_kb = os.path.getsize(OUT_MP4) / 1024.0
    print(f"[FIRE VIDEO] Seamless {LOOP_LEN}-frame real hearth MP4 ready -> {OUT_MP4} ({size_kb:.1f} KB)")


def main():
    extract_raw_frames()
    isolate_grade_and_loop()


if __name__ == "__main__":
    main()
