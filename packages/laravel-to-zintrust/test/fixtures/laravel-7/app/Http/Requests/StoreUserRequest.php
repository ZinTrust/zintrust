<?php

namespace App\Http\Requests;

class StoreUserRequest
{
    public function rules() { return ['name' => 'required', 'email' => 'required|email']; }
}
