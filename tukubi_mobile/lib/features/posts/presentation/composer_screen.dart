import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../shared/widgets/tukubi_button.dart';
import '../../feed/data/feed_repository.dart';
import '../data/draft_store.dart';

/// Publishing center supporting text, multi-photo gallery/camera picker,
/// audience selection, idempotent uploads, and offline-safe local drafts.
class ComposerScreen extends ConsumerStatefulWidget {
  const ComposerScreen({super.key});

  @override
  ConsumerState<ComposerScreen> createState() => _ComposerScreenState();
}

class _ComposerScreenState extends ConsumerState<ComposerScreen> {
  final _contentController = TextEditingController();
  final _picker = ImagePicker();
  final _draftStore = DraftStore();

  String _visibility = 'public';
  final List<XFile> _selectedImages = <XFile>[];
  List<ComposerDraft> _drafts = <ComposerDraft>[];
  String? _activeDraftId;
  String _idempotencyKey = const Uuid().v4();
  bool _publishing = false;

  @override
  void initState() {
    super.initState();
    _loadDrafts();
  }

  @override
  void dispose() {
    _contentController.dispose();
    super.dispose();
  }

  Future<void> _loadDrafts() async {
    final loaded = await _draftStore.loadDrafts();
    if (mounted) setState(() => _drafts = loaded);
  }

  Future<void> _pickImages() async {
    try {
      final picked = await _picker.pickMultiImage(
        imageQuality: 82,
        maxWidth: 1920,
      );
      if (picked.isEmpty || !mounted) return;
      setState(() {
        for (final x in picked) {
          if (_selectedImages.length < 6) {
            _selectedImages.add(x);
          }
        }
      });
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Unable to open photo library.')),
      );
    }
  }

  Future<void> _capturePhoto() async {
    try {
      final picked = await _picker.pickImage(
        source: ImageSource.camera,
        imageQuality: 82,
        maxWidth: 1920,
      );
      if (picked == null || !mounted) return;
      if (_selectedImages.length < 6) {
        setState(() => _selectedImages.add(picked));
      }
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Unable to access camera.')),
      );
    }
  }

  Future<void> _saveDraft() async {
    final text = _contentController.text.trim();
    if (text.isEmpty) return;
    final saved = await _draftStore.saveDraft(
      id: _activeDraftId,
      content: text,
      visibility: _visibility,
    );
    _activeDraftId = saved.id;
    await _loadDrafts();
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Draft saved locally.')),
    );
  }

  Future<void> _publish() async {
    final text = _contentController.text.trim();
    if (text.isEmpty && _selectedImages.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Add text or a photo before posting.')),
      );
      return;
    }

    final repo = ref.read(feedRepositoryProvider);
    if (repo == null) return;

    setState(() => _publishing = true);
    try {
      final postId = await repo.publishPost(
        content: text,
        visibility: _visibility,
        imageFiles: List<XFile>.from(_selectedImages),
        idempotencyKey: _idempotencyKey,
      );
      if (_activeDraftId != null) {
        await _draftStore.deleteDraft(_activeDraftId!);
      }
      if (!mounted) return;
      setState(() {
        _contentController.clear();
        _selectedImages.clear();
        _activeDraftId = null;
        _idempotencyKey = const Uuid().v4();
      });
      await _loadDrafts();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Published to TUKUBI!')),
      );
      context.push('/post/$postId');
    } on AppException catch (e) {
      if (!mounted) return;
      // Preserve draft automatically on network failure.
      if (text.isNotEmpty) {
        await _saveDraft();
      }
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('${e.message} Draft saved locally.')),
      );
    } finally {
      if (mounted) setState(() => _publishing = false);
    }
  }

  void _openDraftsSheet() {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (sheetContext) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.all(TukubiSpacing.md),
          children: [
            Text(
              'Saved Drafts (${_drafts.length})',
              style: Theme.of(sheetContext).textTheme.titleLarge,
            ),
            const SizedBox(height: TukubiSpacing.sm),
            if (_drafts.isEmpty)
              const Padding(
                padding: EdgeInsets.all(TukubiSpacing.lg),
                child: Text('No local drafts yet.', textAlign: TextAlign.center),
              )
            else
              ..._drafts.map(
                (draft) => ListTile(
                  title: Text(
                    draft.content,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                  subtitle: Text(draft.visibility),
                  onTap: () {
                    setState(() {
                      _activeDraftId = draft.id;
                      _contentController.text = draft.content;
                      _visibility = draft.visibility;
                    });
                    Navigator.of(sheetContext).pop();
                  },
                  trailing: IconButton(
                    icon: const Icon(Icons.delete_outline_rounded),
                    onPressed: () async {
                      await _draftStore.deleteDraft(draft.id);
                      await _loadDrafts();
                      if (sheetContext.mounted) Navigator.of(sheetContext).pop();
                    },
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tukubi;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Create'),
        actions: [
          if (_drafts.isNotEmpty)
            TextButton.icon(
              onPressed: _openDraftsSheet,
              icon: const Icon(Icons.drafts_outlined, size: 18),
              label: Text('${_drafts.length}'),
            ),
          TextButton(
            onPressed: _publishing ? null : _saveDraft,
            child: const Text('Save draft'),
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(TukubiSpacing.md),
          children: [
            DropdownButtonFormField<String>(
              initialValue: _visibility,
              decoration: const InputDecoration(
                labelText: 'Audience',
                prefixIcon: Icon(Icons.visibility_outlined),
              ),
              items: const [
                DropdownMenuItem(value: 'public', child: Text('Public')),
                DropdownMenuItem(
                  value: 'followers',
                  child: Text('Followers / Friends'),
                ),
                DropdownMenuItem(value: 'private', child: Text('Only me')),
              ],
              onChanged: (v) {
                if (v != null) setState(() => _visibility = v);
              },
            ),
            const SizedBox(height: TukubiSpacing.md),
            TextField(
              controller: _contentController,
              maxLines: 7,
              minLines: 4,
              maxLength: 5000,
              decoration: const InputDecoration(
                hintText: 'Share something with the Caribbean...',
                alignLabelWithHint: true,
              ),
            ),
            const SizedBox(height: TukubiSpacing.sm),
            Row(
              children: [
                OutlinedButton.icon(
                  onPressed: _publishing ? null : _pickImages,
                  icon: const Icon(Icons.photo_library_outlined),
                  label: const Text('Gallery'),
                ),
                const SizedBox(width: TukubiSpacing.sm),
                OutlinedButton.icon(
                  onPressed: _publishing ? null : _capturePhoto,
                  icon: const Icon(Icons.camera_alt_outlined),
                  label: const Text('Camera'),
                ),
              ],
            ),
            if (_selectedImages.isNotEmpty) ...[
              const SizedBox(height: TukubiSpacing.md),
              SizedBox(
                height: 110,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  itemCount: _selectedImages.length,
                  separatorBuilder: (_, _) =>
                      const SizedBox(width: TukubiSpacing.xs),
                  itemBuilder: (context, index) {
                    return Stack(
                      children: [
                        ClipRRect(
                          borderRadius: BorderRadius.circular(TukubiRadii.md),
                          child: kIsWeb
                              ? Image.network(
                                  _selectedImages[index].path,
                                  width: 110,
                                  height: 110,
                                  fit: BoxFit.cover,
                                )
                              : FutureBuilder<Uint8List>(
                                  future: _selectedImages[index].readAsBytes(),
                                  builder: (_, snap) => snap.hasData
                                      ? Image.memory(
                                          snap.data!,
                                          width: 110,
                                          height: 110,
                                          fit: BoxFit.cover,
                                        )
                                      : const SizedBox(width: 110, height: 110),
                                ),
                        ),
                        Positioned(
                          top: 4,
                          right: 4,
                          child: InkWell(
                            onTap: () => setState(
                              () => _selectedImages.removeAt(index),
                            ),
                            child: Container(
                              padding: const EdgeInsets.all(4),
                              decoration: const BoxDecoration(
                                color: Colors.black54,
                                shape: BoxShape.circle,
                              ),
                              child: const Icon(
                                Icons.close_rounded,
                                size: 16,
                                color: Colors.white,
                              ),
                            ),
                          ),
                        ),
                      ],
                    );
                  },
                ),
              ),
            ],
            const SizedBox(height: TukubiSpacing.lg),
            TukubiButton(
              label: _publishing ? 'Publishing...' : 'Publish',
              isLoading: _publishing,
              onPressed: _publish,
            ),
            const SizedBox(height: TukubiSpacing.xs),
            Text(
              'Uploads are idempotent and drafts stay saved on your device if your connection drops.',
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.textMuted,
              ),
              textAlign: TextAlign.center,
            ),
          ],
        ),
      ),
    );
  }
}
