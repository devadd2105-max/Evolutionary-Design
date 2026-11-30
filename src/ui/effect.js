// Verdicts report the worse of a calm day and the event, so spell out what the event itself adds.
export function eventEffect(calm, res) {
  if (!calm.stable || !res.stable) return '';
  const rise = res.members.map((m, i) => m.util - calm.members[i].util);
  const harder = rise.filter(r => r >= 0.01).length;
  if (!harder) return 'Compared with a calm day: no beam works noticeably harder. The everyday load is still the toughest case for this design.';
  const most = Math.round(Math.max(...rise) * 100);
  const peak = Math.round(res.maxUtil * 100), before = Math.round(calm.maxUtil * 100);
  return `Compared with a calm day: ${harder} beam${harder > 1 ? 's work' : ' works'} harder, by up to ${most} point${most === 1 ? '' : 's'}. ` +
    (peak > before ? `The hardest-worked beam goes from ${before}% to ${peak}%.` : `The hardest-worked beam stays at ${peak}%.`);
}
