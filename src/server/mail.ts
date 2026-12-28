export type SendLink = (email: string, link: string) => Promise<void>;

/** Sends links through Resend, https://resend.com/docs/api-reference/emails/send-email. */
export function mailer(key: string, from: string): SendLink {
  return async (email, link) => {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'User-Agent': 'penultima-online' },
      body: JSON.stringify({
        from, to: email, subject: 'Your link to Penultima Online',
        text: `Open this link to enter Penultima Online:\n\n${link}\n\n`
          + 'It works once and only for 15 minutes. If you did not ask for it, ignore this message.\n',
      }),
      signal: AbortSignal.timeout(10_000),
    });
    // Without the answer's text, which could repeat the address.
    if (!response.ok) throw new Error(`The mail service answered ${response.status}`);
  };
}

/** For development: nothing is sent. */
export const printLink: SendLink = async (email, link) => {
  console.log(`\nSign-in link for ${email}:\n${link}\n`);
};
