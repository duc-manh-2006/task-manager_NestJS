import { ValidationPipe } from '@nestjs/common';
import { DeleteAccountDto, LoginDto, RegisterDto } from './auth.dto';

describe.each([RegisterDto, LoginDto, DeleteAccountDto])('%s password validation', (metatype) => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  const check = (password: unknown) => pipe.transform(
    { email: 'review@example.com', fullName: 'Review', password },
    { type: 'body', metatype },
  );

  it.each(['a'.repeat(72), '\u1ea5'.repeat(24), '\u{1f600}'.repeat(18)])(
    'accepts a password of exactly 72 UTF-8 bytes: %s', async (password) => {
      expect(Buffer.byteLength(password)).toBe(72);
      await expect(check(password)).resolves.toHaveProperty('password', password);
    },
  );

  it.each(['a'.repeat(73), '\u1ea5'.repeat(24) + 'A', '\u1ea5'.repeat(24) + 'B', '\u{1f600}'.repeat(19)])(
    'rejects passwords bcrypt would truncate: %s', async (password) => {
      await expect(check(password)).rejects.toMatchObject({ status: 400 });
    },
  );

  it.each([null, 123456, ''])('rejects invalid password %s', async (password) => {
    await expect(check(password)).rejects.toMatchObject({ status: 400 });
  });
});
