import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../shared/widgets/state_views.dart';
import '../../../shared/widgets/tukubi_avatar.dart';
import '../../../shared/widgets/tukubi_button.dart';
import '../data/profile_repository.dart';

class EditProfileScreen extends ConsumerStatefulWidget {
  const EditProfileScreen({super.key});

  @override
  ConsumerState<EditProfileScreen> createState() => _EditProfileScreenState();
}

class _EditProfileScreenState extends ConsumerState<EditProfileScreen> {
  final _displayNameController = TextEditingController();
  final _usernameController = TextEditingController();
  final _bioController = TextEditingController();
  final _websiteController = TextEditingController();
  final _countryController = TextEditingController();
  final _picker = ImagePicker();

  FullProfile? _original;
  XFile? _newAvatarFile;
  bool _loading = true;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _displayNameController.dispose();
    _usernameController.dispose();
    _bioController.dispose();
    _websiteController.dispose();
    _countryController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final uid = ref.read(currentUserProvider)?.id;
    final repo = ref.read(profileRepositoryProvider);
    if (uid == null || repo == null) return;
    final p = await repo.fetchProfile(uid);
    if (!mounted) return;
    setState(() {
      _original = p;
      _displayNameController.text = p?.displayName ?? '';
      _usernameController.text = p?.username ?? '';
      _bioController.text = p?.bio ?? '';
      _websiteController.text = p?.website ?? '';
      _countryController.text = p?.country ?? '';
      _loading = false;
    });
  }

  Future<void> _pickAvatar() async {
    final picked = await _picker.pickImage(
      source: ImageSource.gallery,
      imageQuality: 85,
      maxWidth: 1024,
    );
    if (picked != null && mounted) {
      setState(() => _newAvatarFile = picked);
    }
  }

  Future<void> _save() async {
    final repo = ref.read(profileRepositoryProvider);
    final orig = _original;
    if (repo == null || orig == null) return;

    final nextDisplay = _displayNameController.text.trim();
    final nextUsername = _usernameController.text.trim().toLowerCase();
    final identityChanged =
        nextDisplay != orig.displayName ||
        (orig.username != null && nextUsername != orig.username);

    // Warn verified non-official accounts per migration 00126 trigger!
    if (orig.isVerified && !orig.isOfficial && identityChanged) {
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Verification re-review required'),
          content: const Text(
            'Changing your display name or username on a verified account will temporarily pause your blue-star badge until our team reviews the change. Continue?',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('Continue'),
            ),
          ],
        ),
      );
      if (confirmed != true) return;
    }

    setState(() => _saving = true);
    try {
      String? avatarUrl;
      if (_newAvatarFile != null) {
        avatarUrl = await repo.uploadAvatar(_newAvatarFile!);
      }
      await repo.updateProfile(
        displayName: nextDisplay,
        username: nextUsername,
        bio: _bioController.text,
        website: _websiteController.text,
        country: _countryController.text,
        avatarUrl: avatarUrl,
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Profile updated.')),
      );
      context.pop();
    } on AppException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Edit profile')),
      body: _loading
          ? const TukubiLoadingView()
          : SafeArea(
              child: ListView(
                padding: const EdgeInsets.all(TukubiSpacing.lg),
                children: [
                  Center(
                    child: Stack(
                      children: [
                        if (_newAvatarFile != null && kIsWeb)
                          CircleAvatar(
                            radius: 46,
                            backgroundImage: NetworkImage(_newAvatarFile!.path),
                          )
                        else if (_newAvatarFile != null)
                          FutureBuilder<Uint8List>(
                            future: _newAvatarFile!.readAsBytes(),
                            builder: (_, snap) => snap.hasData
                                ? CircleAvatar(
                                    radius: 46,
                                    backgroundImage: MemoryImage(snap.data!),
                                  )
                                : const CircleAvatar(radius: 46),
                          )
                        else
                          TukubiAvatar(
                            name: _original?.displayName ?? 'TUKUBI',
                            imageUrl: _original?.avatarUrl,
                            radius: 46,
                            showBorder: true,
                          ),
                        Positioned(
                          bottom: 0,
                          right: 0,
                          child: IconButton.filled(
                            tooltip: 'Change photo',
                            onPressed: _pickAvatar,
                            icon: const Icon(Icons.camera_alt_outlined, size: 18),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: TukubiSpacing.lg),
                  TextField(
                    controller: _displayNameController,
                    decoration: const InputDecoration(labelText: 'Display name'),
                  ),
                  const SizedBox(height: TukubiSpacing.md),
                  TextField(
                    controller: _usernameController,
                    autocorrect: false,
                    decoration: const InputDecoration(
                      labelText: 'Username',
                      prefixText: '@',
                    ),
                  ),
                  const SizedBox(height: TukubiSpacing.md),
                  TextField(
                    controller: _bioController,
                    maxLines: 3,
                    decoration: const InputDecoration(labelText: 'Bio'),
                  ),
                  const SizedBox(height: TukubiSpacing.md),
                  TextField(
                    controller: _countryController,
                    decoration: const InputDecoration(
                      labelText: 'Country or island (optional)',
                    ),
                  ),
                  const SizedBox(height: TukubiSpacing.md),
                  TextField(
                    controller: _websiteController,
                    keyboardType: TextInputType.url,
                    decoration: const InputDecoration(labelText: 'Website'),
                  ),
                  const SizedBox(height: TukubiSpacing.lg),
                  TukubiButton(
                    label: 'Save changes',
                    isLoading: _saving,
                    onPressed: _save,
                  ),
                ],
              ),
            ),
    );
  }
}
