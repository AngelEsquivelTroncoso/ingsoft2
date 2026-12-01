<?php

declare(strict_types=1);

/**
 * Contexto de una petición: lo que cualquier ruta necesita.
 * Se arma una sola vez en index.php y se pasa a los manejadores.
 */
final class Contexto
{
    /** @var array<string, string> Parámetros extraídos de la ruta. */
    public array $params = [];

    public function __construct(
        public readonly PDO $pdo,
        public readonly array $config,
        public readonly ?array $usuario,
        public readonly bool $envioToken,
        public readonly array $cuerpo,
        public readonly array $query,
    ) {
    }

    /** ID del usuario autenticado (las rutas protegidas ya lo validaron). */
    public function usuarioId(): int
    {
        return (int) $this->usuario['id'];
    }
}
