import React, { useState } from 'react';
import {
  Shield,
  EyeOff,
  ExternalLink,
  Keyboard,
  X,
  Check,
  Sparkles,
} from 'lucide-react';
import {
  CLOAK_PRESETS,
  applyTabCloak,
  openAboutBlankCloak,
  CloakPreset,
} from '../utils/cloakManager';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  activeCloak: string;
  onSelectCloak: (presetId: string) => void;
  panicKey: string;
  onSetPanicKey: (key: string) => void;
  panicAction: 'fake_classroom' | 'fake_docs' | 'redirect';
  onSetPanicAction: (action: 'fake_classroom' | 'fake_docs' | 'redirect') => void;
}

export const CloakModal: React.FC<Props> = ({
  isOpen,
  onClose,
  activeCloak,
  onSelectCloak,
  panicKey,
  onSetPanicKey,
  panicAction,
  onSetPanicAction,
}) => {
  const [isRecordingKey, setIsRecordingKey] = useState(false);

  if (!isOpen) return null;

  const handleKeyDownRecord = (e: React.KeyboardEvent) => {
    if (isRecordingKey) {
      e.preventDefault();
      onSetPanicKey(e.key);
      setIsRecordingKey(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="max-w-2xl w-full bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
              <EyeOff className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">Stealth & Cloak Settings</h2>
              <p className="text-xs text-slate-400">Disguise browser tab title, favicon, and emergency panic button</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Section 1: Tab Cloaking Presets */}
        <div>
          <h3 className="text-sm font-semibold text-white mb-2 flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-400" />
            Tab Disguise (Title & Favicon)
          </h3>
          <p className="text-xs text-slate-400 mb-3">
            Clicking a preset immediately rewrites the browser tab name and icon in real-time.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {CLOAK_PRESETS.map((preset) => {
              const isSelected = activeCloak === preset.id;
              return (
                <button
                  key={preset.id}
                  onClick={() => {
                    onSelectCloak(preset.id);
                    applyTabCloak(preset.id);
                  }}
                  className={`p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-all ${
                    isSelected
                      ? 'bg-indigo-600/20 border-indigo-500 text-white shadow-sm ring-1 ring-indigo-500/30'
                      : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-950'
                  }`}
                >
                  <div className="flex items-center gap-3 overflow-hidden">
                    <img
                      src={preset.faviconUrl}
                      alt={preset.name}
                      className="w-5 h-5 object-contain shrink-0 rounded"
                    />
                    <div className="truncate">
                      <span className="text-xs font-bold block truncate">{preset.name}</span>
                      <span className="text-[10px] text-slate-500 block truncate font-mono">
                        {preset.urlPreview}
                      </span>
                    </div>
                  </div>

                  {isSelected && <Check className="w-4 h-4 text-indigo-400 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 2: Panic Button & Hotkey */}
        <div className="pt-4 border-t border-slate-800/80">
          <h3 className="text-sm font-semibold text-white mb-2 flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-amber-400" />
            Emergency Panic Hotkey
          </h3>
          <p className="text-xs text-slate-400 mb-4">
            Pressing this key anywhere in the app instantly triggers the selected disguise action.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Hotkey selection */}
            <div className="bg-slate-950/60 border border-slate-800 p-3.5 rounded-xl flex items-center justify-between">
              <div>
                <span className="text-xs font-medium text-slate-300 block">Trigger Key</span>
                <span className="text-[11px] text-slate-500">Click to record key</span>
              </div>

              <button
                onKeyDown={handleKeyDownRecord}
                onClick={() => setIsRecordingKey(true)}
                className={`px-3 py-1.5 rounded-lg font-mono text-xs font-bold border transition-colors ${
                  isRecordingKey
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500 animate-pulse'
                    : 'bg-slate-800 text-white border-slate-700 hover:bg-slate-700'
                }`}
              >
                {isRecordingKey ? 'Press key...' : panicKey.toUpperCase()}
              </button>
            </div>

            {/* Panic Action */}
            <div className="bg-slate-950/60 border border-slate-800 p-3.5 rounded-xl flex flex-col justify-between">
              <span className="text-xs font-medium text-slate-300 mb-1">Panic Action</span>
              <select
                value={panicAction}
                onChange={(e) => onSetPanicAction(e.target.value as 'fake_classroom' | 'fake_docs' | 'redirect')}
                className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="fake_classroom">Open Fake Google Classroom</option>
                <option value="fake_docs">Open Fake Google Docs Note</option>
                <option value="redirect">Redirect tab to Classroom</option>
              </select>
            </div>
          </div>
        </div>

        {/* Section 3: About:Blank Cloaker */}
        <div className="pt-4 border-t border-slate-800/80 bg-indigo-950/20 p-4 rounded-2xl border border-indigo-500/20">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h4 className="text-xs font-bold text-indigo-300 uppercase tracking-wider mb-1">
                About:Blank Stealth Cloaker
              </h4>
              <p className="text-xs text-slate-300">
                Spawns StudyMath inside a clean <code className="bg-slate-900 px-1 py-0.5 rounded text-amber-300 font-mono">about:blank</code> tab iframe to bypass history tracking.
              </p>
            </div>

            <button
              onClick={() => openAboutBlankCloak()}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 shadow-md transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Launch About:Blank
            </button>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            onClick={onClose}
            className="px-6 py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-semibold transition-colors"
          >
            Save & Close
          </button>
        </div>
      </div>
    </div>
  );
};
