<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Foundation\Auth\User as Authenticatable;

class User extends Authenticatable
{
    protected string $table = 'users';
    protected array $fillable = ['name', 'email'];
    protected array $hidden = ['password'];

    public string $displayName { get => $this->name; }

    public function slug(): string
    {
        return $this->name |> strtolower(...);
    }

    public function posts()
    {
        return $this->hasMany(Post::class);
    }
}
