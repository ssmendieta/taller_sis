import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, Max, Min } from 'class-validator';

export class FiltroDashboardDto {
  @IsOptional()
  @IsDateString({}, { message: 'La fecha "desde" debe tener formato de fecha válido (YYYY-MM-DD o ISO8601).' })
  desde?: string;

  @IsOptional()
  @IsDateString({}, { message: 'La fecha "hasta" debe tener formato de fecha válido (YYYY-MM-DD o ISO8601).' })
  hasta?: string;
}

// ABC-508: filtro de serie semanal de un KPI.
export class FiltroSerieSemanalDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'La cantidad de semanas debe ser un número entero.' })
  @Min(1, { message: 'Debe consultar al menos 1 semana.' })
  @Max(52, { message: 'El máximo permitido es 52 semanas.' })
  semanas?: number;

  @IsOptional()
  @IsDateString({}, { message: 'La fecha "hasta" debe tener formato de fecha válido (YYYY-MM-DD o ISO8601).' })
  hasta?: string;
}
