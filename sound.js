/**
 * sound.js — Web Audio API Synthesizer for NEON X-O
 * Generates crisp arcade sound effects with zero external audio assets.
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "neon_xo_muted";

  let audioCtx = null;
  let userMuted = loadMuteState();
  let adMuted = false;
  let focusMuted = false;
  let platformMuted = false;

  function loadMuteState() {
    try {
      return Boolean(global.localStorage && global.localStorage.getItem(STORAGE_KEY) === "true");
    } catch (_) {
      return false;
    }
  }

  function saveMuteState(value) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, String(value));
      }
    } catch (_) {
      // Ignore storage errors in private/restricted contexts
    }
  }

  /**
   * Lazily initializes and resumes the Web Audio context on user interaction.
   * @returns {AudioContext|null}
   */
  function getContext() {
    const AudioContextClass = global.AudioContext || global.webkitAudioContext;
    if (!AudioContextClass) {
      return null;
    }

    if (!audioCtx) {
      audioCtx = new AudioContextClass();
    }

    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }

    return audioCtx;
  }

  /**
   * Plays a single oscillator envelope tone.
   */
  function playTone({
    type = "sine",
    startFreq = 440,
    endFreq = 440,
    duration = 0.1,
    volume = 0.14,
    delay = 0,
  }) {
    if (userMuted || adMuted || focusMuted || platformMuted) return;

    const ctx = getContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function syncAudioContextState() {
    if (!audioCtx) return;
    if (userMuted || adMuted || focusMuted || platformMuted) {
      if (audioCtx.state === "running") {
        audioCtx.suspend().catch(() => {});
      }
    } else if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  }

  const SoundFX = {
    isMuted() {
      return userMuted;
    },

    isEffectivelyMuted() {
      return userMuted || adMuted || focusMuted || platformMuted;
    },

    setMuted(nextMuted) {
      userMuted = Boolean(nextMuted);
      saveMuteState(userMuted);
      syncAudioContextState();
      return userMuted;
    },

    /**
     * Temporarily mutes/restores audio for ad overlays without altering
     * the player's saved mute preference.
     */
    setAdMuted(isAdOpen) {
      adMuted = Boolean(isAdOpen);
      syncAudioContextState();
      return this.isEffectivelyMuted();
    },

    /**
     * Temporarily mutes/restores audio on tab hide / window blur.
     */
    setFocusMuted(isHiddenOrBlurred) {
      focusMuted = Boolean(isHiddenOrBlurred);
      syncAudioContextState();
      return this.isEffectivelyMuted();
    },

    /**
     * Mirrors Playgama platform audio state (platform.isAudioEnabled / AUDIO_STATE_CHANGED).
     */
    setPlatformMuted(isDisabledByPlatform) {
      platformMuted = Boolean(isDisabledByPlatform);
      syncAudioContextState();
      return this.isEffectivelyMuted();
    },

    toggleMute() {
      const next = this.setMuted(!userMuted);
      if (!next && !adMuted && !focusMuted && !platformMuted) {
        this.playClick();
      }
      return next;
    },

    /** Subtle UI button click */
    playClick() {
      playTone({
        type: "triangle",
        startFreq: 680,
        endFreq: 420,
        duration: 0.055,
        volume: 0.09,
      });
    },

    /** Clean arcade pop when placing X or O */
    playPop(player) {
      if (player === "X") {
        playTone({
          type: "sine",
          startFreq: 460,
          endFreq: 760,
          duration: 0.09,
          volume: 0.16,
        });
      } else {
        playTone({
          type: "triangle",
          startFreq: 360,
          endFreq: 560,
          duration: 0.1,
          volume: 0.16,
        });
      }
    },

    /** Bright ascending synth chime for victory */
    playWin() {
      const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
      notes.forEach((freq, idx) => {
        playTone({
          type: "triangle",
          startFreq: freq,
          endFreq: freq * 1.01,
          duration: idx === notes.length - 1 ? 0.28 : 0.14,
          volume: 0.15,
          delay: idx * 0.075,
        });
      });
    },

    /** Low descending arcade tone when player loses against AI */
    playLose() {
      const notes = [330, 261.63, 196]; // E4 -> C4 -> G3
      notes.forEach((freq, idx) => {
        playTone({
          type: "sawtooth",
          startFreq: freq,
          endFreq: freq * 0.92,
          duration: 0.18,
          volume: 0.08,
          delay: idx * 0.1,
        });
      });
    },

    /** Soft low neutral double-tone for a draw */
    playDraw() {
      playTone({
        type: "sine",
        startFreq: 280,
        endFreq: 240,
        duration: 0.14,
        volume: 0.11,
        delay: 0,
      });
      playTone({
        type: "sine",
        startFreq: 240,
        endFreq: 210,
        duration: 0.18,
        volume: 0.11,
        delay: 0.13,
      });
    },
  };

  global.SoundFX = SoundFX;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = SoundFX;
  }
})(typeof window !== "undefined" ? window : globalThis);
