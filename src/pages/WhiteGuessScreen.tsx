import { useState } from 'react';
import type { Player, WhiteGuessTrigger } from '../core/types';

export interface WhiteGuessScreenProps {
  whitePlayer: Player | null;
  trigger: WhiteGuessTrigger;
  onResolveGuess: (isCorrect: boolean) => void;
}

export function WhiteGuessScreen({
  whitePlayer,
  trigger,
  onResolveGuess,
}: WhiteGuessScreenProps) {
  const [typedGuess, setTypedGuess] = useState('');
  const playerName = whitePlayer ? whitePlayer.name : 'Mũ trắng';

  const isFinalTwo = trigger === 'FINAL_TWO';

  return (
    <div
      className="flex min-h-[calc(100dvh-6.5rem)] flex-col justify-between space-y-5 py-2"
      data-testid="white-guess-screen"
    >
      <div className="space-y-4 rounded-3xl border border-fuchsia-500/40 bg-slate-900/95 p-6 text-center shadow-xl">
        <span className="inline-block rounded-full border border-fuchsia-400/50 bg-fuchsia-500/20 px-4 py-1 text-xs font-extrabold tracking-wider text-fuchsia-200 uppercase">
          {isFinalTwo
            ? 'Phán quyết 2 người cuối cùng'
            : 'Cơ hội lật kèo của Mũ trắng'}
        </span>

        <h1 className="break-words text-[30px] leading-tight font-extrabold text-fuchsia-300">
          {playerName} là Mũ trắng!
        </h1>

        {isFinalTwo ? (
          <p className="text-sm leading-relaxed text-slate-200">
            Ván chơi chỉ còn <strong>2 người sống sót cuối cùng</strong> và{' '}
            <strong>{playerName}</strong> là Mũ trắng! Hãy đoán từ khóa của{' '}
            <strong className="text-emerald-300">phe Dân thường</strong>: nếu
            đoán đúng bạn thắng ngay, nếu đoán sai người còn lại sẽ thắng!
          </p>
        ) : (
          <p className="text-sm leading-relaxed text-slate-200">
            <strong>{playerName}</strong> vừa bị bình chọn loại nhưng được quyền
            đoán 1 lần duy nhất từ khóa của{' '}
            <strong className="text-emerald-300">phe Dân thường</strong> để cướp
            chiến thắng ngay lập tức!
          </p>
        )}

        <div className="space-y-2 pt-2 text-left">
          <label
            htmlFor="white-guess-input"
            className="block text-xs font-semibold text-slate-300"
          >
            Ghi chú từ dự đoán (hoặc {playerName} đọc to cho cả nhóm nghe):
          </label>
          <input
            id="white-guess-input"
            type="text"
            value={typedGuess}
            onChange={(e) => setTypedGuess(e.target.value)}
            placeholder="Nhập từ của Dân thường..."
            className="min-h-[50px] w-full rounded-xl border border-slate-700 bg-slate-950 px-4 text-base font-bold text-slate-100 placeholder:font-normal placeholder:text-slate-400 focus:border-fuchsia-400 focus:outline-none"
          />
          <p className="text-xs text-slate-300">
            Lưu ý: Những người Dân thường trong nhóm cùng lắng nghe và xác nhận
            đáp án bên dưới (không tự đọc lộ từ khóa nếu câu trả lời sai!).
          </p>
        </div>
      </div>

      <div className="space-y-3">
        <button
          type="button"
          data-testid="white-guess-correct"
          onClick={() => onResolveGuess(true)}
          className="min-h-[56px] w-full rounded-2xl bg-emerald-400 px-5 text-base font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 transition-all hover:bg-emerald-300 active:scale-[0.99]"
        >
          Cả nhóm công nhận ĐÚNG
        </button>

        <button
          type="button"
          data-testid="white-guess-wrong"
          onClick={() => onResolveGuess(false)}
          className="min-h-[56px] w-full rounded-2xl border border-rose-500/60 bg-rose-500/20 px-5 text-base font-extrabold text-rose-100 transition-all hover:bg-rose-500/30 active:scale-[0.99]"
        >
          CHƯA ĐÚNG
        </button>
      </div>
    </div>
  );
}
