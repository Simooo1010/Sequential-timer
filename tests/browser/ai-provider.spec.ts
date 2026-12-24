import { expect, test } from '@playwright/test';

// AI panel with a provider chosen by the user. The provider is mocked: no real call is made.

const plan = JSON.stringify({ title: 'Study', activities: [{ name: 'Read', kind: 'work', minutes: 25 }] });

test('a key with a known prefix picks its provider, and the call goes only to that provider', async ({ page }) => {
  const seen: { url: string; auth: string | undefined; body: string }[] = [];
  await page.route('https://api.anthropic.com/**', async (route) => {
    const req = route.request();
    seen.push({ url: req.url(), auth: req.headers()['x-api-key'], body: req.postData() ?? '' });
    await route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: JSON.stringify({ content: [{ type: 'text', text: plan }] }),
    });
  });
  await page.goto('/#/plan');
  await page.getByRole('button', { name: 'Plan with AI' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Your API key').fill('sk-ant-test-key-123456');
  await expect(dlg.getByLabel('AI provider')).toHaveValue('anthropic');
  await dlg.getByRole('button', { name: 'Save key' }).click();
  await expect(dlg.getByText('sent to Anthropic (Claude) (model claude-haiku-5-5)')).toBeVisible();
  await dlg.getByLabel('Describe the session').fill('study for 25 minutes');
  await dlg.getByRole('button', { name: 'Generate' }).click();
  await expect(dlg.getByText('Read')).toBeVisible();
  expect(seen).toHaveLength(1);
  expect(seen[0]?.url).toBe('https://api.anthropic.com/v1/messages');
  expect(seen[0]?.auth).toBe('sk-ant-test-key-123456');
  expect(JSON.parse(seen[0]?.body ?? '{}')).toMatchObject({ model: 'claude-haiku-5-5' });
  await page.screenshot({ path: 'test-results/ai-dialog.png' });
});

test('a provider that says there is no credit shows a clear message', async ({ page }) => {
  await page.route('https://api.openai.com/**', (route) => route.fulfill({ status: 402, headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
  await page.goto('/#/plan');
  await page.getByRole('button', { name: 'Plan with AI' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Your API key').fill('sk-proj-abcdefghijk');
  await dlg.getByRole('button', { name: 'Save key' }).click();
  await dlg.getByLabel('Describe the session').fill('x');
  await dlg.getByRole('button', { name: 'Generate' }).click();
  await expect(dlg.getByRole('alert')).toContainText('no credit left');
});
