import { Transform } from 'class-transformer';
import { IsByteLength, IsEmail, IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

// Bỏ khoảng trắng thừa và đưa về chữ thường: An@x.com và an@x.com là một
const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class RegisterDto {
  @Transform(normalizeEmail)
  @IsEmail()
  email: string;

  @MinLength(6)
  @IsByteLength(0, 72, { message: 'Mật khẩu không được vượt quá 72 byte UTF-8' })
  password: string;

  @IsNotEmpty()
  @MaxLength(100)
  fullName: string;
}

export class LoginDto {
  @Transform(normalizeEmail)
  @IsEmail()
  email: string;

  @IsNotEmpty()
  @IsByteLength(0, 72, { message: 'Mật khẩu không được vượt quá 72 byte UTF-8' })
  password: string;
}

export class DeleteAccountDto {
  @IsNotEmpty()
  @IsByteLength(0, 72, { message: 'Mật khẩu không được vượt quá 72 byte UTF-8' })
  password: string;
}

export class UpdateProfileDto {
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @IsNotEmpty({ message: 'Vui lòng nhập họ tên' })
  @MaxLength(100)
  fullName: string;
}

export class ChangePasswordDto {
  @IsNotEmpty()
  @IsByteLength(0, 72, { message: 'Mật khẩu không được vượt quá 72 byte UTF-8' })
  currentPassword: string;

  @MinLength(6, { message: 'Mật khẩu mới phải có ít nhất 6 ký tự' })
  @IsByteLength(0, 72, { message: 'Mật khẩu không được vượt quá 72 byte UTF-8' })
  newPassword: string;

  @IsNotEmpty()
  @IsByteLength(0, 72, { message: 'Mật khẩu không được vượt quá 72 byte UTF-8' })
  confirmPassword: string;
}

export class ChangeEmailDto {
  @Transform(normalizeEmail)
  @IsEmail({}, { message: 'Email mới không hợp lệ' })
  email: string;

  @IsNotEmpty()
  @IsByteLength(0, 72, { message: 'Mật khẩu không được vượt quá 72 byte UTF-8' })
  currentPassword: string;
}
