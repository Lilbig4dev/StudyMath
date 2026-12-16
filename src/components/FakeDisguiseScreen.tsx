import React, { useState } from 'react';
import { RotateCcw, ArrowLeft, MoreVertical, Plus, Menu } from 'lucide-react';

interface Props {
  mode: 'classroom' | 'docs';
  onExit: () => void;
}

export const FakeDisguiseScreen: React.FC<Props> = ({ mode, onExit }) => {
  const [docContent, setDocContent] = useState(
    'AP Calculus BC - Problem Set #4\n\n' +
    'Exercise 1: Evaluate the limit as x approaches 0 of (sin(3x) / x).\n' +
    'Solution: Using L’Hôpital’s Rule or standard trigonometric identity, lim (3 cos(3x) / 1) = 3.\n\n' +
    'Exercise 2: Find the derivative of f(x) = ln(x² + 4).\n' +
    'Solution: By the chain rule, f’(x) = (1 / (x² + 4)) · 2x = 2x / (x² + 4).\n\n' +
    'Exercise 3: Determine whether the series sum(1 / n²) from n=1 to infinity converges.\n' +
    'Solution: By the p-series test with p = 2 > 1, the series converges to π² / 6.'
  );

  if (mode === 'classroom') {
    return (
      <div className="fixed inset-0 z-50 bg-[#f8f9fa] text-[#3c4043] flex flex-col font-sans select-text">
        {/* Google Classroom Top Nav */}
        <header className="h-16 border-b border-[#dadce0] bg-white px-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button className="p-2 hover:bg-slate-100 rounded-full text-[#5f6368]">
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2">
              <img
                src="https://ssl.gstatic.com/classroom/favicon.png"
                alt="Classroom"
                className="w-6 h-6"
              />
              <span className="text-xl font-normal text-[#5f6368]">Google Classroom</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button className="p-2 hover:bg-slate-100 rounded-full text-[#5f6368]">
              <Plus className="w-5 h-5" />
            </button>
            <div className="w-8 h-8 rounded-full bg-emerald-700 text-white flex items-center justify-center font-bold text-sm">
              S
            </div>
            {/* Secret unobtrusive double-click exit */}
            <button
              onClick={onExit}
              title="Return to StudyMath"
              className="text-[10px] text-slate-300 hover:text-slate-600 px-1 py-0.5"
            >
              [esc]
            </button>
          </div>
        </header>

        {/* Classroom Course Cards */}
        <main className="flex-1 p-6 max-w-6xl mx-auto w-full grid grid-cols-1 md:grid-cols-3 gap-6 overflow-y-auto">
          {[
            {
              title: 'AP Calculus BC - Period 3',
              teacher: 'Dr. Henderson',
              color: 'bg-emerald-700',
              due: 'Due tomorrow: Problem Set #4',
            },
            {
              title: 'Honors Chemistry - Period 5',
              teacher: 'Mrs. Davis',
              color: 'bg-indigo-700',
              due: 'Due Friday: Lab Report: Stoichiometry',
            },
            {
              title: 'World Literature - Period 1',
              teacher: 'Mr. Sterling',
              color: 'bg-blue-800',
              due: 'No work due soon',
            },
          ].map((course, idx) => (
            <div
              key={idx}
              className="bg-white rounded-lg border border-[#dadce0] overflow-hidden shadow-sm flex flex-col justify-between h-72 hover:shadow-md transition-shadow"
            >
              <div className={`${course.color} p-4 text-white relative`}>
                <div className="flex justify-between items-start">
                  <h3 className="font-medium text-lg leading-snug line-clamp-2">{course.title}</h3>
                  <button className="text-white/80 hover:text-white">
                    <MoreVertical className="w-5 h-5" />
                  </button>
                </div>
                <p className="text-xs text-white/80 mt-1">{course.teacher}</p>
              </div>

              <div className="p-4 flex-1">
                <span className="text-xs font-medium text-[#3c4043] block mb-1">Upcoming</span>
                <p className="text-xs text-[#5f6368]">{course.due}</p>
              </div>

              <div className="border-t border-[#dadce0] p-3 flex justify-end gap-3 text-[#5f6368]">
                <button className="text-xs font-medium hover:text-black">Open folder</button>
              </div>
            </div>
          ))}
        </main>
      </div>
    );
  }

  // Google Docs Cloak
  return (
    <div className="fixed inset-0 z-50 bg-[#f8f9fa] text-[#202124] flex flex-col font-sans select-text">
      {/* Google Docs Toolbar */}
      <header className="bg-white border-b border-[#dadce0] px-4 py-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src="https://ssl.gstatic.com/docs/documents/images/kix-favicon7.ico"
              alt="Docs"
              className="w-7 h-7"
            />
            <div>
              <div className="flex items-center gap-2">
                <span className="font-medium text-sm text-[#202124]">Calculus Homework Set #4</span>
                <span className="text-[10px] text-slate-400">Saved to Drive</span>
              </div>
              <div className="flex items-center gap-3 text-xs text-[#5f6368] mt-0.5">
                <span>File</span>
                <span>Edit</span>
                <span>View</span>
                <span>Insert</span>
                <span>Format</span>
                <span>Tools</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button className="px-4 py-1.5 bg-[#c2e7ff] text-[#001d35] font-semibold text-xs rounded-full">
              Share
            </button>
            <button
              onClick={onExit}
              title="Return to StudyMath"
              className="text-[10px] text-slate-300 hover:text-slate-600 px-1 py-0.5"
            >
              [esc]
            </button>
          </div>
        </div>
      </header>

      {/* Document Page Canvas */}
      <main className="flex-1 overflow-y-auto p-8 flex justify-center bg-[#f0f4f9]">
        <div className="w-full max-w-[800px] min-h-[900px] bg-white shadow-md border border-[#dadce0] p-12 text-sm leading-relaxed">
          <textarea
            value={docContent}
            onChange={(e) => setDocContent(e.target.value)}
            className="w-full h-full min-h-[700px] resize-none border-none focus:outline-none font-serif text-[#202124] text-base leading-relaxed bg-transparent"
          />
        </div>
      </main>
    </div>
  );
};
