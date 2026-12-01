<?php
header('Location: ' . (is_file(__DIR__ . '/data/config.php') ? 'panel/' : 'install.php'));
