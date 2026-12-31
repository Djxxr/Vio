/** The number of unread messages a page puts in its title: "(3) Messenger", "Inbox (12) – …", "3 new messages". */
export function unreadIn(title: string): number {
  const text = String(title || '').replace(/[\u200e\u200f\u202a-\u202e]/g, '');
  const m =
    /\((\d{1,4})\+?\)/.exec(text) ||
    /^(\d{1,4})\s+(?:\S+\s+)?(?:notifications?|messages?|unread|powiadomie\S*|wiadomo\S*)/i.exec(
      text,
    );
  return m ? Number(m[1]) : 0;
}

export const badgeText = (count: number) => (count > 99 ? '99+' : String(count));
