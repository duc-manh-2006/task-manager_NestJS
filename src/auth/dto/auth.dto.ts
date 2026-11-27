import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, MaxLength, MinLength } from 'class-validator';

// Bỏ khoảng trắng thừa và đưa về chữ thường: An@x.com và an@x.com là một
const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class RegisterDto {
  @Transform(normalizeEmail)
  @IsEmail()
  email: string;

  @MinLength(6)
  @MaxLength(72) // bcrypt chỉ xử lý tối đa 72 byte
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
  @MaxLength(72)
  password: string;
}

export class DeleteAccountDto {
  @IsNotEmpty()
  @MaxLength(72)
  password: string;
}